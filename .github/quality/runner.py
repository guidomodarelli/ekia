"""Expose a consistent JSON result for the Make targets."""
import json
import sys

from diagnostics import diagnostic


def report(name, errors, **summary):
    """Return a nonzero exit status on any unfulfilled condition."""
    command = f'make -s -C .github/quality {name}'
    errors = [diagnostic(error, command) for error in errors]
    print(json.dumps({'check': name, 'ok': not errors, 'errors': errors, **summary}, ensure_ascii=False))
    raise SystemExit(int(bool(errors)))


def read_request():
    """Malformed or truncated JSON never authorizes a transition."""
    try:
        return json.load(sys.stdin)
    except (RecursionError, ValueError):
        return None


def read_markdown(name):
    """Reject corrupt input before preparing or checking any part of the contract."""
    from issue import finding
    try:
        return sys.stdin.buffer.read().decode('utf-8')
    except UnicodeDecodeError:
        report(name, [finding('Markdown', 'El documento tiene una codificación inválida.',
                              'Usá una copia completa en UTF-8 y repetí la comprobación.')])


def run(name):
    """Check dependencies before reading or contacting any service."""
    try:
        from checks import checklist, readiness
        from issue import parse
    except ModuleNotFoundError as error:
        if error.name not in ('markdown_it', 'mdurl'):
            raise
        report(name, [{'id': 'Markdown', 'reason': 'Falta el lector de Markdown.',
                       'correction': 'Activá el entorno y ejecutá python3 -m pip install --require-hashes '
                                     '-r .github/quality/requirements.txt desde la raíz.'}])
    if name == 'verify-issue-dependencies':
        from dependencies import verify_dependencies
        return verify_dependencies()
    if name == 'verify-issue-transition':
        from transitions import verify
        history, errors = verify(read_request())
        report(name, errors, **history.summary())
    if name == 'verify-issue-project':
        from project import verify
        report(name, verify(read_request()))
    check = {'verify-issue-readiness': readiness, 'verify-issue-checklist': checklist}[name]
    report(name, check(parse(read_markdown(name))))
