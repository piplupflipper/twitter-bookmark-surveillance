# Twitter Bookmark Surveillance

twitter のブックマークをローカルに全て保存  

## 機能

-   ブックマークしたツイートの情報をローカルのdbに記録
-   ツイート本文をテキストファイルとして保存
-   ツイートに含まれる画像/動画をダウンロード

## 認証設定

このツールは、あなたのブラウザのログイン情報 (Cookie) を使用します  
手元環境で認証情報を取得し、それを動作環境（ubuntu server等）に持っていって稼働させる想定です  
そのため、初回のみ以下の手順で認証情報を `auth.json` ファイルとして保存する必要があります  

#### ステップ1: デバッグモードでChromeを起動、twitterにログイン

WSL環境から以下のコマンドを実行すると、ホスト側のchromeが起動します  
（wsl2のnetworkingMode=mirroredである必要あり）  
`https://x.com` にアクセスしてログインを完了させてください  

```bash
bash scripts/run_wslhost_chrome.sh
```

#### ステップ2: 認証情報の保存

Xにログインした状態を保ったまま、**別の新しいターミナルを開き**、プロジェクトディレクトリで以下のコマンドを実行します  

```bash
tsx src/saveAuth.ts
```

ターミナルに「ログインが完了したら、このWSLターミナルでEnterキーを押してください」と表示されます  
指示に従ってEnterキーを押すと、プロジェクトのルートに `auth.json` ファイルが生成されます  
これにて認証設定は完了です  

`auth.json` にはエクスポート元ブラウザの全サイトの Cookie が含まれますが、実行時には x.com / twitter.com (サブドメインを含む) の Cookie と localStorage だけをブラウザに読み込みます  
除外した件数は起動時のログに出力されます  

## 実行

以下のコマンドを実行すると、ブックマークの取得と保存が開始されます  

```bash
cp .env.example .env
docker compose up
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
