.PHONY: public-build ci-local hook simulate-aggregator up up-full down reset seed seed-demo allergen-sheet e2e e2e-full smoke load memory contracts handover scan zap backup restore secrets logs ps migrate reports-rebuild test-platform trust-ca export-ca

up:
	bash scripts/platform.sh up

up-full:
	bash scripts/platform.sh up-full

down:
	bash scripts/platform.sh down

reset:
	bash scripts/platform.sh reset

public-build:
	bash scripts/platform.sh public-build

seed:
	bash scripts/platform.sh seed

seed-demo:
	bash scripts/platform.sh seed-demo

allergen-sheet:
	bash scripts/platform.sh allergen-sheet

e2e:
	bash scripts/platform.sh e2e

e2e-full:
	bash scripts/platform.sh e2e-full $(r)

smoke:
	bash scripts/platform.sh smoke

scan:
	bash scripts/platform.sh scan

zap:
	bash scripts/platform.sh zap

load:
	bash scripts/platform.sh load $(x)

memory:
	bash scripts/platform.sh memory

contracts:
	bash scripts/platform.sh contracts

handover:
	bash scripts/platform.sh handover

backup:
	bash scripts/platform.sh backup

restore:
	bash scripts/platform.sh restore $(b)

secrets:
	bash scripts/platform.sh secrets

logs:
	bash scripts/platform.sh logs $(s)

ps:
	bash scripts/platform.sh ps

migrate:
	bash scripts/platform.sh migrate $(s)

reports-rebuild:
	bash scripts/platform.sh reports-rebuild

test-platform:
	bash scripts/platform.sh test-platform

trust-ca:
	bash scripts/platform.sh trust-ca

export-ca:
	bash scripts/platform.sh export-ca

hook:
	bash scripts/platform.sh hook $(p) $(e)

simulate-aggregator:
	bash scripts/platform.sh simulate-aggregator $(p) $(s) $(k)

ci-local:
	bash scripts/ci-local.sh $(REPO)
