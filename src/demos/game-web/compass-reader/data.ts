export type Block = { t: 'p' | 'code' | 'note' | 'list'; text: string }
export interface Section { id: string; title: string; blocks: Block[] }

const p = (text: string): Block => ({ t: 'p', text })
const code = (text: string): Block => ({ t: 'code', text })
const note = (text: string): Block => ({ t: 'note', text })
const list = (text: string): Block => ({ t: 'list', text })

export const DOC_TITLE = 'はこぶね 導入ガイド'
export const DOC_LEAD = '静的サイトを 1 つのコマンドで運ぶデプロイツール「はこぶね」の、最初の 1 時間のための案内です。上から順に読めば、自分のサイトが公開されるところまで進みます。'

export const SECTIONS: Section[] = [
  {
    id: 'intro', title: 'はじめに', blocks: [
      p('はこぶねは、ビルド済みのフォルダをそのまま受け取り、世界 14 か所の配信拠点へ運ぶための道具です。サーバーの用意も、設定画面でのクリックも要りません。必要なのは、公開したいフォルダと、ターミナルだけです。'),
      p('このガイドは 9 つの章でできています。前半の 3 章で最初の公開までを終え、後半でプレビュー、独自ドメイン、巻き戻し、自動化へ進みます。急ぐ人は第 3 章まで読めば十分です。'),
      note('このガイドの例は、すべてバージョン 4.2 で確かめています。3 系を使っている場合は、コマンド名の先頭が hkb になります。'),
      p('読み進める前に、公開したいサイトが手元でビルドできることだけ確かめておいてください。はこぶねはビルドを代わりに行いません。運ぶことだけに集中しています。'),
    ],
  },
  {
    id: 'install', title: 'インストール', blocks: [
      p('はこぶねは 1 つの実行ファイルで配られています。依存するランタイムはありません。macOS、Linux、Windows のどれでも、次の 1 行で入ります。'),
      code('curl -fsSL https://hakobune.example/install.sh | sh\n\n# 入ったことを確かめる\nhakobune --version\n# => hakobune 4.2.0'),
      p('インストール先はホームディレクトリの下の .hakobune/bin です。システム全体には何も書き込まないので、管理者権限は要りません。消したくなったら、そのフォルダを捨てるだけで元に戻ります。'),
      list('macOS 12 以降 (Apple シリコン / Intel)'),
      list('Linux (glibc 2.28 以降、または musl)'),
      list('Windows 10 以降 (PowerShell 版のスクリプトあり)'),
      p('次に、アカウントとの紐づけを行います。ブラウザが開き、表示された 6 桁の番号をターミナルと見比べて承認します。トークンを手で貼り付ける手順はありません。'),
      code('hakobune login\n# ブラウザで 482-913 を確認して「許可」を押してください…\n# ✓ shiomi としてログインしました'),
    ],
  },
  {
    id: 'first', title: '最初のデプロイ', blocks: [
      p('準備はこれだけです。ビルド済みのフォルダがある場所で、次のコマンドを打ってください。フォルダ名は dist、build、public、out の順に自動で探されます。'),
      code('cd my-site\nhakobune ship\n\n# ↑ 214 ファイル (3.8 MB) を見つけました\n# ↑ 変わったのは 12 ファイルです\n# ✓ 公開しました  https://my-site.hakobune.example  (4.1 秒)'),
      p('2 回目からは、変わったファイルだけが送られます。1 万ファイルのサイトでも、1 行直しただけなら 2 秒ほどで終わります。比べているのは更新日時ではなく中身のハッシュなので、ビルドし直しただけで全部が送られ直すことはありません。'),
      note('公開された URL は、世界中から見える状態です。まだ見せたくないものは、第 5 章のプレビュー環境へ送ってください。'),
      p('うまくいかないときは、ship の後ろに --dry を付けると、何を送るつもりなのかだけを表示して止まります。実際には何も公開されません。'),
      p('ここまでで、最初の公開は終わりです。急いでいる人は、ここで読むのをやめても大丈夫です。'),
    ],
  },
  {
    id: 'config', title: '設定ファイル', blocks: [
      p('コマンドの後ろに毎回オプションを書く代わりに、プロジェクトの一番上に hakobune.toml を置けます。書かなかった項目は、既定の値で動きます。'),
      code('# hakobune.toml\nname = "my-site"\ndir  = "dist"\n\n[headers."/assets/*"]\ncache-control = "public, max-age=31536000, immutable"\n\n[[redirects]]\nfrom = "/blog/:slug"\nto   = "/journal/:slug"\ncode = 301'),
      p('よく使うのは、キャッシュの長さを決める headers と、古い URL を新しい URL へ送る redirects の 2 つです。どちらも上から順に評価され、最初に当てはまった 1 つだけが使われます。'),
      p('設定を変えたあとは、hakobune check で文法と矛盾を確かめられます。たとえば、同じ URL を 2 つのリダイレクトが取り合っていると、ここで教えてくれます。'),
      list('name — 公開先の名前。URL の先頭になる'),
      list('dir — 運ぶフォルダ。既定は自動で探す'),
      list('ignore — 送らないファイルの並び。.git と node_modules は最初から除かれる'),
      note('設定ファイルに秘密の値を書かないでください。API キーなどは、第 8 章で説明する環境変数で渡します。'),
    ],
  },
  {
    id: 'preview', title: 'プレビュー環境', blocks: [
      p('本番に出す前に、誰かに見てもらいたいことがあります。--preview を付けると、本番とは別の、使い捨ての URL に公開されます。'),
      code('hakobune ship --preview\n# ✓ プレビューを作りました\n#   https://my-site--a41f.hakobune.example\n#   7 日後に自動で消えます'),
      p('プレビューの URL は、送るたびに新しく作られます。古いものは残るので、月曜の案と水曜の案を並べて見比べられます。7 日たつと自動で消えますが、--keep 30d のように延ばすこともできます。'),
      p('検索エンジンに拾われないよう、プレビューには自動で noindex のヘッダーが付きます。パスワードをかけたいときは --protect を足してください。URL を知っていても、合言葉がなければ開けません。'),
      p('見てもらって問題がなければ、同じ中身をそのまま本番に上げられます。ビルドし直す必要はありません。'),
      code('hakobune promote a41f\n# ✓ a41f を本番にしました (0.8 秒)'),
    ],
  },
  {
    id: 'domain', title: '独自ドメインと証明書', blocks: [
      p('自分のドメインで公開するには、ドメインを登録し、DNS に 1 行足します。証明書の取得と更新は、はこぶねが自動で行います。'),
      code('hakobune domain add www.shiomi.example\n\n# DNS に次の 1 行を足してください:\n#   www  CNAME  my-site.hakobune.example.\n# 確認できしだい、証明書を発行します (ふつう 2 分以内)'),
      p('DNS の変更が世界中に行き渡るまで、長いと 1 時間ほどかかります。待っている間もコマンドを開いたままにしておく必要はありません。hakobune domain status で、いつでも進み具合を見られます。'),
      note('www なしのドメイン (shiomi.example) を使うときは、CNAME の代わりに ALIAS か ANAME を使います。お使いの DNS がどちらにも対応していない場合は、表示される 2 つの IP アドレスを A レコードに書いてください。'),
      p('証明書は 60 日ごとに自動で更新されます。更新に 3 回続けて失敗したときだけ、登録したメールアドレスに知らせが届きます。'),
    ],
  },
  {
    id: 'rollback', title: 'ロールバック', blocks: [
      p('公開したあとで間違いに気づいても、あわてる必要はありません。過去 30 回分の公開は、すべてそのまま残っています。'),
      code('hakobune history\n#   e7c2  今日 14:02   12 ファイル変更   ← 本番\n#   a41f  今日 11:30    3 ファイル変更\n#   90bd  昨日 18:45  104 ファイル変更\n\nhakobune rollback a41f\n# ✓ a41f に戻しました (0.6 秒)'),
      p('ロールバックは、ファイルを送り直すのではなく、配信拠点が指している先を切り替えるだけです。だから 1 秒かかりません。戻したあとで、やはり新しいほうが正しかったと分かったら、同じコマンドで進め直せます。'),
      p('どの回とどの回で何が変わったのかは、hakobune diff a41f e7c2 で確かめられます。ファイル単位の一覧に加えて、HTML なら変わった行まで表示されます。'),
    ],
  },
  {
    id: 'ci', title: 'CI から使う', blocks: [
      p('手元から送るのに慣れたら、プッシュのたびに自動で公開されるようにしましょう。CI では、ブラウザでのログインの代わりに、デプロイ専用のトークンを使います。'),
      code('hakobune token create --name ci --scope ship\n# hkb_live_…  (この 1 回しか表示されません)'),
      p('作ったトークンは、CI の秘密の変数に HAKOBUNE_TOKEN という名前で入れます。この変数があると、はこぶねはログインの手順を飛ばします。'),
      code('# .ci/deploy.yml\nsteps:\n  - run: npm ci && npm run build\n  - run: hakobune ship --preview\n    if: branch != "main"\n  - run: hakobune ship\n    if: branch == "main"'),
      p('上の例では、main 以外のブランチはプレビューに、main は本番に送られます。プルリクエストごとに URL ができるので、レビューする人はコードと画面を同時に見られます。'),
      note('トークンの権限は、できるだけ狭くしてください。ship だけを許したトークンは、ドメインの追加や削除、ロールバックができません。'),
    ],
  },
  {
    id: 'trouble', title: '困ったとき', blocks: [
      p('うまく動かないときは、まず hakobune doctor を試してください。ネットワーク、ログインの状態、設定ファイル、フォルダの中身を順に調べ、直し方と一緒に報告します。'),
      code('hakobune doctor\n# ✓ ネットワーク\n# ✓ ログイン (shiomi)\n# ! hakobune.toml の 9 行目: redirects の from が重なっています\n# ✓ dist フォルダ (214 ファイル)'),
      list('公開したのに古いままに見える — ブラウザのキャッシュか、headers の max-age が長すぎる'),
      list('404 になる — dir が違うフォルダを指している。--dry で送るファイルを確かめる'),
      list('証明書が発行されない — DNS の CNAME がまだ行き渡っていない'),
      p('それでも解決しないときは、doctor の出力を貼って相談してください。出力には、トークンや秘密の値は含まれません。'),
      p('ここまで読んだあなたは、もう地図の全部を歩きました。おつかれさまでした。'),
    ],
  },
]
