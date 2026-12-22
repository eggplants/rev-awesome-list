# <img src="./public/favicon.svg" alt="logo" width="40" align="top"> <ins>rev-awesome-list</ins>

[![CI](https://github.com/eggplants/rev-awesome-list/actions/workflows/ci.yml/badge.svg)](https://github.com/eggplants/rev-awesome-list/actions/workflows/ci.yml)

[English](./README.md) | 日本語

あるリポジトリやサイト、ツールを載せている awesome リストを探す検索サイト

- サイト: <https://egpl.dev/rev-awesome-list/>

## 検索

| 検索語                                     | 見つかるもの                                               |
| ------------------------------------------ | ---------------------------------------------------------- |
| `BurntSushi/ripgrep`                       | そのリポジトリ、またはその中のページにリンクしているリスト |
| `https://www.sqlite.org/`, `docs.rs/regex` | その URL にリンクしているリスト                            |
| `neovim plugin`                            | 名前か URL にすべての語を含む、リストのリンク先            |

完全に一致するものが先頭に、続いて掲載しているリストの多い順に並びます。リストごとに、スター数、リンクのある節の見出し、リストに書かれた説明を表示します。最後の語は入力の途中でも検索できます。

検索語はページの URL に入ります: <https://egpl.dev/rev-awesome-list/?q=BurntSushi/ripgrep>

## しくみ

毎晩 GitHub Actions が次の処理をします。

1. awesome リストの README を取得する（`scripts/crawl.ts`）。対象は、トピックが `awesome`、`awesome-list`、`awesome-lists` のいずれかでスターが 50 以上のリポジトリと、[sindresorhus/awesome](https://github.com/sindresorhus/awesome) からリンクされているリポジトリで、約 5,400 件ある
2. 各 README のリンクを読み取り、リンク先ごとに、それを載せているリストをまとめる（`scripts/build-index.ts`）。リンク先は約 84 万件で、約 18,000 個の小さな JSON ファイル（260 MB）に分けて書き出す
3. ページとこれらのファイルを GitHub Pages にデプロイする

サーバーはありません。ブラウザは、検索語と結果に対応するファイルだけを取得します。ファイルは 1 個あたり 150 KB 以下です。

GitHub の検索では同じことができません。コード検索は対象を awesome リストに絞れず、リポジトリ検索の `in:readme` は大半のリストを取りこぼします。

### 制限

- 読むのは各リストの README だけで、項目を別のファイルに分けているリストのそのファイルは読まない
- リストはトピックで探す。トピックのないリストは、sindresorhus/awesome からリンクされている場合だけ対象になる
- GitHub のリポジトリは、どのページへのリンクでも 1 つの項目として扱う。それ以外の URL は書かれたとおりに比べるので、`sqlite.org` と `sqlite.org/index.html` は別の項目になる
- 語を探すのは名前と URL で、説明文は探さない

## 開発

[mise](https://mise.jdx.dev/) が必要です。

```sh
mise install
mise run install
mise run data:crawl  # gh のトークンでリストを .data/ に取得する（約 7 分）
mise run data:build  # public/data/ にインデックスを作る
mise run dev         # http://localhost:4321/rev-awesome-list/
```

`mise run data:crawl --min-stars 20000` なら、約 700 件を 1 分以内に取得できます。

## デプロイ

```bash
$EDITOR gh-infra.yaml # metadata と variables[name=DEPLOY_REPOSITORY].value
gh infra apply

# GitHub Actions から GitHub Pages へデプロイできるようにする
gh api -X POST repos/{owner}/{repo}/pages -f build_type=workflow
```

以後は `master` への push のたびと毎晩、クロールしてデプロイします。サイトは、GitHub Pages がそのリポジトリに割り当てた URL（独自ドメインを含む）に合わせてビルドされます。

60 日間何も動きのないリポジトリでは、GitHub が定期実行を止めます。Dependabot が毎月出すプルリクエストをマージしていれば止まりません。

## ライセンス

[MIT](./LICENSE)

リストと、リストに書かれた説明の権利は、それぞれの作者にあります。
