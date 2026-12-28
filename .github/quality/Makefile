CHECKS := verify-issue-readiness verify-issue-checklist verify-issue-dependencies verify-issue-transition verify-issue-project \
          issue-contract issue-snapshot verify-acceptance-criteria verify-issue-evidence

.PHONY: $(CHECKS)
$(CHECKS):
	@python3 -c 'from runner import run; run("$@")'
