CHECKS := verify-issue-readiness verify-issue-checklist verify-issue-dependencies verify-issue-transition verify-issue-project

.PHONY: $(CHECKS)
$(CHECKS):
	@python3 -c 'from runner import run; run("$@")'
