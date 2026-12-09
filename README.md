# Twitter Bookmark Surveillance

twitter のブックマークをローカルに全て保存  

## 機能

-   ブックマークしたツイートの情報をローカルのdbに記録
-   ツイート本文をテキストファイルとして保存
-   ツイートに含まれる画像/動画をダウンロード

## コマンド

開発・運用のコマンドは Makefile にまとめています  
`make` (または `make help`) で target の一覧を表示します  

| target | 内容 |
| --- | --- |
| `make install` | 依存パッケージをインストールする (`npm ci`) |
| `make env` | `.env.example` から `.env` を作る (既存の `.env` は上書きしない) |
| `make chrome` | WSL からホスト側の Chrome をデバッグモードで起動する |
| `make auth` | 起動中の Chrome から認証情報を `auth.json` に保存する |
| `make up` | イメージをビルドし、ブックマークの取得と保存を実行する |
| `make down` | コンテナを停止・削除する |
| `make logs` | コンテナのログを追う |
| `make dev` | ローカルで `src/main.ts` を実行する (デバッガ待ち受け 9229) |
| `make build` / `make typecheck` / `make test` | ビルド / 型チェック / 単体テスト |
| `make lint` / `make format` | biome で lint・format を修正込みで実行する |
| `make check` | lint・format・型チェック・単体テストを修正なしで実行する |

## 認証設定

このツールは、あなたのブラウザのログイン情報 (Cookie) を使用します  
手元環境で認証情報を取得し、それを動作環境（ubuntu server等）に持っていって稼働させる想定です  
そのため、初回のみ以下の手順で認証情報を `auth.json` ファイルとして保存する必要があります  

#### ステップ1: デバッグモードでChromeを起動、twitterにログイン

WSL環境から以下のコマンドを実行すると、ホスト側のchromeが起動します  
（wsl2のnetworkingMode=mirroredである必要あり）  
`https://x.com` にアクセスしてログインを完了させてください  

```bash
make chrome
```

#### ステップ2: 認証情報の保存

Xにログインした状態を保ったまま、**別の新しいターミナルを開き**、プロジェクトディレクトリで以下のコマンドを実行します  

```bash
make install  # 初回のみ
make auth
```

ターミナルに「ログインが完了したら、このWSLターミナルでEnterキーを押してください」と表示されます  
指示に従ってEnterキーを押すと、プロジェクトのルートに `auth.json` ファイルが生成されます  
これにて認証設定は完了です  

`auth.json` には x.com / twitter.com (サブドメインを含む) の Cookie と localStorage だけを保存し、エクスポート元ブラウザにある他のサイトの認証情報は書き出しません  
除外した件数は保存時のログに出力されます  
ファイルの権限は所有者だけが読み書きできる `600` にします  

この絞り込みを入れる前に作った `auth.json` には他のサイトの Cookie が含まれているため、`make auth` で作り直してください  
実行時にも同じ絞り込みをかけてからブラウザに読み込むので、作り直す前の `auth.json` でも x.com / twitter.com 以外の Cookie は使われません  

## 実行

以下のコマンドを実行すると、ブックマークの取得と保存が開始されます  

```bash
make env
make up
```

## 設定

`.env` (docker compose の場合) または環境変数で以下を指定できます  
いずれも未設定なら既定の動作になります  

| 変数 | 既定値 | 内容 |
| --- | --- | --- |
| `PROXY_SERVER` | (なし) | 経由する HTTP プロキシ 例: `http://proxy.example.com:8080` |
| `PROXY_USERNAME` | (なし) | プロキシの認証ユーザー名 |
| `PROXY_PASSWORD` | (なし) | プロキシの認証パスワード |
| `IGNORE_HTTPS_ERRORS` | `false` | `true` で TLS 証明書エラーを無視する |
| `GOTO_WAIT_UNTIL` | `domcontentloaded` | ページ遷移の完了とみなす時点 (`load` / `domcontentloaded` / `networkidle` / `commit`) |
| `GOTO_TIMEOUT_MS` | `120000` | ページ遷移と、遷移後のツイート要素の出現を待つタイムアウト (ミリ秒) |
| `RETRY_MAX_ATTEMPTS` | `5` | 失敗したツイートを再処理する上限回数 |

### プロキシ配下での実行

認証付き HTTP プロキシの配下では、`PROXY_SERVER` / `PROXY_USERNAME` / `PROXY_PASSWORD` を設定してください  
`PROXY_SERVER=http://user:pass@proxy.example.com:8080` のように URL に認証情報を含めることもできます (記号はパーセントエンコードする)  
設定したプロキシは Chromium のページ読み込み、画像のダウンロード、ffmpeg による動画のダウンロードに使われます  

プロキシが TLS 通信を復号して検査する (独自の証明書で署名し直す) 環境では、証明書エラーで接続できないため `IGNORE_HTTPS_ERRORS=true` も設定してください  
証明書の検証を無効にするので、必要な環境でのみ有効にしてください  

`HTTPS_PROXY` などの一般的なプロキシ環境変数は、このツールの設定としては読みません  
ただし Linux の Chromium は `HTTPS_PROXY` を自前で参照し、その URL に含まれる認証情報は使わずに接続しようとします  
認証付きプロキシの配下では `HTTPS_PROXY` が設定済みでも `PROXY_*` を設定してください (`PROXY_SERVER` を設定すると Chromium はそちらを使います)  

## 保存先

取得したツイートのデータは、プロジェクト内の `bookmarks` ディレクトリに保存されます  

-   テキスト: `(ツイートID)_(日付)_.txt`
-   画像: `(ツイートID)_(日付)_(番号).jpg` など
-   動画: `(ツイートID)_(日付)_video.mp4`

### DB (`bookmarks/bookmarks.sqlite`)

| テーブル | 内容 |
| --- | --- |
| `processed_tweets` | 保存したツイート 1 件につき 1 行 本文 (`tweet_text`)、URL、著者のハンドル (`author_handle`) と表示名 (`author_name`)、投稿日時 (`tweet_created_at`、ISO 8601)、本文が途中で切れている可能性 (`text_truncated`、1 なら切れている) |
| `tweet_media` | ツイートの画像・動画のファイル名 (`kind` は `image` / `video`、`idx` は並び順) 枚数の上限はない |
| `failures` | 処理に失敗したツイート エラー内容 (`error`)、失敗回数 (`attempts`)、最後に失敗した日時 (`failed_at`) |

`processed_tweets` の `image_filename_1`〜`image_filename_4` と `video_filename` は互換のために残しています (画像は先頭 4 枚まで)  
画像の全件は `tweet_media` を参照してください  

```sql
-- ツイートごとの画像・動画
SELECT t.id, t.author_handle, m.kind, m.idx, m.filename
FROM processed_tweets t JOIN tweet_media m ON m.tweet_id = t.id
ORDER BY t.id, m.kind, m.idx;
```

旧バージョンで作った DB は、起動時に自動で新しいスキーマへ移行します  
移行前の DB は `bookmarks.sqlite.bak-v0-(日時)` としてバックアップされます  
旧バージョンで DB に記録されなかった 5 枚目以降の画像は、保存先のファイル名から `tweet_media` に補完されます  
既存の行の著者・投稿日時・`text_truncated` は空 (NULL) のままです  

### 失敗したツイートの再処理

画像のダウンロードのタイムアウトなどで処理に失敗したツイートは `failures` に記録されます  
次回の実行では、ブックマーク一覧のスキャンより先に、失敗したツイートの詳細ページを 1 件ずつ開いて再処理します  
成功すると `failures` から消え、`RETRY_MAX_ATTEMPTS` 回失敗したツイート (削除済みなど) は以降再処理しません  
実行の最後に、処理済み・失敗・リトライ成功の件数と、残っている失敗記録の件数がログに出力されます  

```sql
SELECT tweet_id, attempts, failed_at, error FROM failures ORDER BY failed_at;
```
