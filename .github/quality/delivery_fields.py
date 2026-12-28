"""Check the same fields before issuing or accepting an immutable receipt."""
from transitions import BLOCKED, CHANGES, DONE, REQUIREMENTS, REVIEW as REVIEW_STAGE, VERIFY, distinct_events

DELIVERY_FIELDS = {'issue', 'current', 'audit', 'evidence'}
CURRENT = {'version', 'subject', 'kind', 'runs', 'files', 'contract', 'events', 'reviewer_id', 'delivery',
           'preparation', 'inputs'}
AUDIT = {'subject', 'version', 'by', 'link', 'snapshot', 'contract', 'files', 'changes', 'interface', 'risk',
         'replays', 'controls', 'decisions'}
EVIDENCE = {'version', 'subject', 'requirements', 'review', 'snapshot'}
REVIEW = {'by', 'version', 'link', 'verdicts', 'snapshot'}
RUN = {'case', 'covers', 'command', 'date', 'expected', 'observed', 'result', 'version', 'files', 'link', 'uses'}
CONTROL = {'change', 'expected_failure', 'expected', 'observed', 'result', 'command', 'version', 'date', 'link'}
EVENT_EXTRAS = {BLOCKED: {'cause', 'reason'}, CHANGES: {'version', 'criterion', 'scope'},
                REVIEW_STAGE: {'version'}, VERIFY: {'version'}, DONE: {'version'}}


def allowed_events(events):
    prior = None
    for event in distinct_events(events):
        state = event['state']
        allowed = {'state', 'actor', *REQUIREMENTS[state], *EVENT_EXTRAS.get(state, ())}
        if prior == BLOCKED:
            allowed.add('resolution')
        if event.keys() - allowed:
            return False
        prior = state
    return True


def allowed_sections(document):
    """The report is immutable. Reject undeclared fields instead of silently rewriting a snapshot."""
    audit, current, evidence = document['audit'], document['current'], document['evidence']
    if (document.keys() != DELIVERY_FIELDS or current.keys() - CURRENT or audit.keys() - AUDIT
            or evidence.keys() - EVIDENCE or evidence['review'].keys() - REVIEW):
        return False
    for group, fields in ((current['runs'], RUN | {'source'}), (audit['replays'], RUN),
                          (audit['controls'], CONTROL), (audit['decisions'], {'decision', 'observation'}),
                          (evidence['requirements'], {'implementation', 'files', 'runs'})):
        if any(row.keys() - fields for row in group.values()):
            return False
    return allowed_events(current['events'])
