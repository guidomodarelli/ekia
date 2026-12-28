CHECKS := verify-issue-readiness verify-issue-checklist verify-issue-dependencies

.PHONY: $(CHECKS)
$(CHECKS):
	@python3 -c 'from runner import run; run("$@")'
