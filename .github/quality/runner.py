"""Expose a consistent JSON result for the Make targets."""
import json
import sys


def report(name, errors, **summary):
    """Return a nonzero exit status on any unfulfilled condition."""
    print(json.dumps({'check': name, 'ok': not errors, 'errors': errors, **summary}, ensure_ascii=False))
    raise SystemExit(int(bool(errors)))


def unique_keys(pairs):
    """Repeated JSON keys could replace a reported failure with a later value."""
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('El documento JSON contiene claves duplicadas.')
        result[key] = value
    return result


def reject_constant(value):
    raise ValueError('El documento debe usar números finitos.')


def decode_document(text):
    """Reject malformed or truncated documents without printing their contents."""
    try:
        value = json.loads(text, object_pairs_hook=unique_keys, parse_constant=reject_constant)
        # Escaped unpaired surrogates and out-of-range exponents can survive decoding.
        json.dumps(value, ensure_ascii=False, allow_nan=False).encode()
        return value
    except (RecursionError, ValueError):
        return None


def read_request():
    return decode_document(sys.stdin.read())


def read_markdown(name):
    """Reject corrupt input before preparing or checking any part of the contract."""
    from issue import finding
    try:
        return sys.stdin.buffer.read().decode('utf-8')
    except UnicodeDecodeError:
        summary = {'contract': {}} if name == 'issue-contract' else {}
        report(name, [finding('Markdown', 'El documento tiene una codificación inválida.',
                              'Usá una copia completa en UTF-8 y repetí la comprobación.')], **summary)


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
    if name == 'verify-epic-completion':
        from epics import verify_epic
        return verify_epic()
    if name == 'verify-issue-transition':
        from transitions import verify
        history, errors = verify(read_request())
        report(name, errors, **history.summary())
    if name == 'verify-issue-project':
        from project import verify
        report(name, verify(read_request()))
    if name == 'issue-snapshot':
        from artifacts import snapshot
        from issue import finding
        current = read_request()
        if not isinstance(current, dict) or not current:
            report(name, [finding('Informe', 'Falta un registro válido.',
                                  'Indicá un único documento JSON sin claves repetidas.')])
        report(name, [], snapshot=snapshot(current))
    if name == 'issue-contract':
        from evidence import contract
        issue = parse(read_markdown(name))
        errors = readiness(issue)
        report(name, errors, contract={} if errors else contract(issue))
    if name in ('verify-acceptance-criteria', 'verify-issue-evidence'):
        from evidence import verify
        errors, verified = verify(read_request(), criteria_only=name == 'verify-acceptance-criteria')
        report(name, errors, verified=verified)
    if name == 'verify-independent-review':
        from review import verify
        errors, verified = verify(read_request())
        report(name, errors, verified=verified)
    if name == 'verify-definition-of-done':
        from completion import verify
        errors, verified = verify(read_request())
        report(name, errors, verified=verified)
    check = {'verify-issue-readiness': readiness, 'verify-issue-checklist': checklist}[name]
    report(name, check(parse(read_markdown(name))))
