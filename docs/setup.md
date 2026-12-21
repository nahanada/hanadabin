# セットアップ手順（あなたの操作）

すべてカード登録なしで進められます。順番どおりに行ってください。
各手順の終わりに「私に教えてほしいこと」を書いています。**パスワードやシークレットは貼らないでください**（URLと、公開前提の anon キーだけで足ります）。

## 1. Supabase（データベース・認証・ファイル保管）

1. https://supabase.com にアクセスし、「Start your project」からサインアップします（GitHubアカウント `nahanada` でのログインが簡単です）
2. 「New project」を作成します
   - Name: `hanadabin`
   - Database Password: 自動生成したものを、**自分のパスワード管理に保存**（私には不要）
   - Region: **Northeast Asia (Tokyo)**
   - Plan: **Free**
3. 左メニュー「SQL Editor」→「New query」を開き、[supabase/migrations/0001_init.sql](../supabase/migrations/0001_init.sql) の中身を全部貼り付けて「Run」します
   - `Success` と出れば完了です。エラーが出たら、その文面を私に貼ってください（修正します）
4. 左メニュー「Project Settings」→「API」で次の2つを控えます
   - **Project URL**（`https://xxxx.supabase.co`）
   - **anon public** キー（公開前提のキー。`service_role` は**絶対に使わない・貼らない**）
5. 左メニュー「Project Settings」→「Realtime」（または Realtime の Settings）で、**「Allow public access」がオン**になっているか確認します（リスナー画面への即時反映に使います）
6. 左メニュー「Authentication」→「URL Configuration」は、Vercelの公開URLが決まってから設定します（手順3の後）

私に教えてほしいこと: SQLの実行結果（成功／エラー文）、Project URL、anon キー

## 2. Google Cloud（Googleログイン）

アカウントは `hanadanahanada@gmail.com` を使います。

1. https://console.cloud.google.com にアクセスします
2. 上部のプロジェクト選択 →「新しいプロジェクト」→ 名前 `hanadabin` で作成します（組織・請求の設定は不要）
3. 左メニュー「APIとサービス」→「OAuth 同意画面」（「Google Auth Platform」と表示される場合あり）を開き、設定を始めます
   - アプリ名: `はなだ便`
   - ユーザーサポートメール: `hanadanahanada@gmail.com`
   - 対象（ユーザーの種類）: **外部**
   - 連絡先メール: `hanadanahanada@gmail.com`
   - スコープは追加しない（既定の email / profile / openid のみ）
4. 同意画面の「公開ステータス」を **「本番環境に公開」（In production）** にします
   - 「テスト」のままだと、配信者がログインできる人が限られ、トークンも約7日で切れるため、必ず本番にします
   - メール・プロフィールのみの利用なので、Googleの審査は不要です
5. 「クライアント」（または「認証情報」）→「クライアントを作成」→ 種類 **ウェブ アプリケーション**
   - 名前: `hanadabin-web`
   - **承認済みのリダイレクト URI**: `https://<Supabaseのプロジェクト参照ID>.supabase.co/auth/v1/callback`
     （Project URL の `https://` の後ろ〜`.supabase.co` までがプロジェクト参照IDです）
6. 作成後に表示される **クライアントID** と **クライアントシークレット** を控えます
7. Supabase に戻り、「Authentication」→「Sign In / Providers」→ **Google** を開いて有効化し、クライアントIDとシークレットを貼り付けて保存します
   - ここに貼る以外の場所（チャットなど）には、シークレットを出さないでください

私に教えてほしいこと: 完了した旨だけ（ID・シークレットは不要）

## 3. GitHub と Vercel（公開）

1. GitHub（`nahanada`）で新しいリポジトリを **Public** で作成します
   - 名前: `hanadabin`（READMEなどは追加しない・空のまま）
2. このフォルダのコミットとプッシュは、私が代わりに行えます（「コミットして」と伝えてください）。プッシュ前にリポジトリのURLを教えてください
3. https://vercel.com にGitHubアカウントでサインアップします（Hobby プラン。カード不要）
4. 「Add New → Project」→ `hanadabin` リポジトリを Import します
   - Framework Preset: **Vite**（自動検出されます）
   - Environment Variables に次の2つを追加します
     - `VITE_SUPABASE_URL` = Project URL
     - `VITE_SUPABASE_ANON_KEY` = anon キー
5. 「Deploy」します。公開URL（`https://hanadabin-xxxx.vercel.app`）を控えます（任意で Project Name を `hanadabin` にして短いURLにできます）
6. Supabase →「Authentication」→「URL Configuration」を設定します
   - Site URL: Vercelの公開URL
   - Redirect URLs: `<Vercelの公開URL>/**` と `http://localhost:5173/**` の2つ

私に教えてほしいこと: リポジトリURL、Vercelの公開URL

## 4. 休眠対策の予備（あとで）

- Vercel Cron（1日1回）は、手順3のデプロイで自動的に有効になります（`/api/keepalive`）
- 外部の無料定期実行サービス（cron-job.org など）にアカウントを作り、`<公開URL>/api/keepalive` を週1回以上呼ぶ設定をします（詳細は実装後に案内します）
- GitHub Actions の予備（`.github/workflows/keepalive.yml`）を使う場合は、リポジトリの Settings → Secrets に `SUPABASE_URL` と `SUPABASE_ANON_KEY` を登録します

## 5. 手元で動かす場合（任意）

```powershell
copy .env.example .env   # 中身を手順1の値に書き換える
npm install
npm run dev              # http://localhost:5173
```
