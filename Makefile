# 開発・運用コマンドの入口
# 一覧は `make help` で表示する

.DEFAULT_GOAL := help

.PHONY: help
help: ## target の一覧を表示する
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

# ---- セットアップ ----

.PHONY: install
install: ## 依存パッケージをインストールする
	npm ci

.PHONY: env
env: ## .env.example から .env を作る (既存の .env は上書きしない)
	@if [ -e .env ]; then echo ".env は既にあります"; else cp .env.example .env && echo ".env を作成しました"; fi

# ---- 認証 ----

.PHONY: chrome
chrome: ## WSL からホスト側の Chrome をデバッグモードで起動する
	bash scripts/run_wslhost_chrome.sh

.PHONY: auth
auth: ## 起動中の Chrome から x.com / twitter.com の認証情報だけを auth.json に保存する
	npx tsx src/saveAuth.ts

# ---- 実行 (docker compose) ----

.PHONY: up
up: ## ブックマークの取得と保存を実行する
	docker compose up --build

.PHONY: down
down: ## コンテナを停止・削除する
	docker compose down

.PHONY: logs
logs: ## コンテナのログを追う
	docker compose logs -f

# ---- 開発 ----

.PHONY: dev
dev: ## ローカルで main.ts を実行する (デバッガ待ち受け 9229)
	npm run dev

.PHONY: build
build: ## dist/ にビルドする
	npm run build

.PHONY: typecheck
typecheck: ## 型チェックする
	npm run typecheck

.PHONY: test
test: ## 単体テストを実行する
	npm test

.PHONY: lint
lint: ## biome で lint と format を修正込みで実行する
	npm run lint

.PHONY: format
format: ## biome で format する
	npm run format

.PHONY: check
check: ## CI 相当の検査 (lint・format・型・テスト) を修正なしで実行する
	npm run lint:ci
	npm run format:ci
	npm run typecheck
	npm test
