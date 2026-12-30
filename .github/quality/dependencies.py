"""Check a graph using the trusted repository context, independently of issue content."""
from dataclasses import dataclass, field
import os
import sys

from checks import checklist
from github_api import GitHubError, get, identity, relations
from issue import Issue, finding, parse
from policy import peers, repository_policy
from references import REPOSITORY, resolve
from runner import report

GUIDANCE = {
    'configuration': ('Configuración de acceso inválida.', 'Usá nombres de repositorio en formato organización/proyecto.'),
    'pull_request': ('La referencia es un PR.', 'Indicá la tarea que contiene sus criterios de entrega.'),
    'open': ('La tarea sigue abierta.', 'Completá y verificá esa entrega antes de continuar.'),
    'unconfirmed': ('Cierre sin confirmación de entrega.', 'Confirmá el motivo y la evidencia del cierre.'),
    'discarded': ('Una tarea descartada no acredita entrega.', 'Recuperá y verificá el trabajo pendiente.'),
    'cycle': ('Dependencia circular.', 'Corregí la relación que vuelve a una tarea en curso.'),
    'invalid': ('Relación incompleta.', 'Corregí el campo de dependencias o la lista de tareas hijas.'),
    'reference': ('Referencia inválida.', 'Indicá el repositorio y un número de tarea válido.'),
    'forbidden': ('Repositorio fuera del alcance permitido.', 'Verificá la dependencia en el entorno autorizado.'),
    'client': ('No se pudo ejecutar gh.', 'Instalá GitHub CLI y comprobá el acceso de lectura.'),
    'timeout': ('Se agotó el tiempo de consulta.', 'Comprobá la conexión y repetí la lectura.'),
    'access': ('Tarea inexistente o sin acceso.', 'Comprobá la referencia y el permiso de lectura de Issues.'),
    'limit': ('Se alcanzó el límite de GitHub.', 'Esperá la renovación de la cuota y repetí la consulta.'),
    'rejected': ('GitHub rechazó la consulta.', 'Comprobá la referencia y los parámetros de consulta.'),
    'unavailable': ('Falló la lectura de GitHub.', 'Comprobá el servicio y repetí la consulta.'),
    'incomplete': ('La consulta devolvió datos insuficientes.', 'Repetí la lectura completa antes de aprobar.'),
}


@dataclass
class Graph:
    root: str | None
    issues: dict[str, Issue] = field(default_factory=dict)
    documents: dict[str, dict] = field(default_factory=dict, repr=False)
    edges: dict[str, dict[str, str]] = field(default_factory=dict)
    native: dict[str, dict[str, list[str]]] = field(default_factory=dict, repr=False)
    paths: dict[str, str] = field(default_factory=dict)
    incomplete: dict[str, set[str]] = field(default_factory=dict, repr=False)
    postorder: list[str] = field(default_factory=list, repr=False)
    errors: list[dict] = field(default_factory=list)

    def block(self, identifier, code, status=None):
        """Identify the offending row, keeping the actual repository and its text private."""
        error = finding(identifier, *GUIDANCE[code])
        error['code'] = code
        if status:
            error['status'] = status
        self.errors.append(error)


def row(parent, identifier):
    """Only expose a chain of local checklist positions to the caller."""
    return f'{parent}/{identifier}' if parent else identifier


def check_delivery(graph, path, data, issue):
    """A completed status needs an affirmative reason and all the delivery checks."""
    if data.get('state') == 'open':
        graph.block(path, 'open')
    elif data.get('state_reason') in ('not_planned', 'duplicate'):
        graph.block(path, 'discarded')
    elif data.get('state') != 'closed' or data.get('state_reason') != 'completed':
        graph.block(path, 'unconfirmed')
    else:
        for error in checklist(issue):
            graph.errors.append({**error, 'code': 'checklist', 'id': row(path, error['id'])})


def outgoing(graph, current, issue, native):
    """Merge Markdown and native references without double counting a delivery."""
    path = graph.paths[current]
    owner = current.partition('#')[0]
    dependencies = issue.fields.get('Dependencias')
    invalid = {error['id'] for error in issue.errors}
    if not dependencies or 'Dependencias' in invalid:
        graph.incomplete.setdefault(current, set()).add('B')
        graph.block(row(path, 'Dependencias'), 'invalid')
        dependencies = 'Ninguna'
    if 'Hijas' in invalid or (issue.fields.get('Tipo') == 'Épica' and not issue.children):
        graph.incomplete.setdefault(current, set()).add('H')
        graph.block(row(path, 'Hijas'), 'invalid')
    declared = {'H': [reference for reference, _ in issue.children], 'B': [] if dependencies == 'Ninguna' else dependencies.split(',')}
    edges = {}
    for group, references in declared.items():
        seen = set()
        # Preserve the position of every declared row, even after invalid or aliased entries.
        for position, reference in enumerate(references, 1):
            target = resolve(reference.strip(), owner)
            identifier = f'{group}{position:02}'
            if not target:
                graph.incomplete.setdefault(current, set()).add(group)
                graph.block(row(path, identifier), 'reference')
            elif target not in seen:
                seen.add(target)
                edges[identifier] = target
        count = len(references)
        for target in native[group]:
            if target not in seen:
                count += 1
                seen.add(target)
                edges[f'{group}{count:02}'] = target
    return edges


def inspect(reference, repository, allowed=(), *, read=get):
    """Walk each dependency once. Only links back into the current branch are cycles."""
    root = resolve(reference, repository)
    graph = Graph(root)
    permitted = {repo.strip().lower() for repo in (repository, *allowed) if repo.strip()}
    paired = peers(repository.lower())
    permitted.update(paired)
    lookup = repository_policy(read, repository.lower(), '')
    if any(not REPOSITORY.fullmatch(repo) for repo in permitted):
        graph.block('Repositorios', 'configuration')
        return graph
    if not root:
        graph.block('Raíz', 'reference')
        return graph
    stack = [(root, '', False)]
    active = set()
    while stack:
        current, path, leaving = stack.pop()
        if leaving:
            active.remove(current)
            graph.postorder.append(current)
            continue
        if current in active:
            graph.block(path, 'cycle')
            continue
        if current in graph.paths:
            continue
        graph.paths[current] = path
        owner, number = current.split('#')
        if owner not in permitted:
            graph.block(path or 'Raíz', 'forbidden')
            continue
        endpoint = f'repos/{owner}/issues/{number}'
        try:
            if owner in paired:
                lookup(owner)  # Check the public project identity before requesting any issue.
            data = read(endpoint)
            if identity(data) != current or 'body' not in data or not isinstance(data['body'], (str, type(None))):
                raise GitHubError('incomplete')
            if 'pull_request' in data:
                raise GitHubError('pull_request')
            graph.documents[current] = data
            issue = graph.issues[current] = parse(data['body'] or '')
            if path:
                check_delivery(graph, path, data, issue)
            links, failures = relations(read, endpoint, data)
            graph.native[current] = links
            if failures:
                graph.incomplete[current] = set(failures)
                for group, error in failures.items():
                    label = 'Hijas' if group == 'H' else 'Dependencias'
                    graph.block(row(path, label), error.code, error.status)
        except GitHubError as error:
            graph.block(path or 'Raíz', error.code, error.status)
            continue
        edges = graph.edges[current] = outgoing(graph, current, issue, links)
        active.add(current)
        stack.append((current, path, True))
        for identifier, target in reversed(edges.items()):
            stack.append((target, row(path, identifier), False))
    return graph


def verify_dependencies():
    """The issue cannot extend the allowlist, select a host or provide credentials."""
    graph = inspect(sys.stdin.read().strip(), os.environ.get('GITHUB_REPOSITORY', ''),
                    os.environ.get('QUALITY_REPOSITORIES', '').split(','))
    report('verify-issue-dependencies', graph.errors, visited=len(graph.issues))
