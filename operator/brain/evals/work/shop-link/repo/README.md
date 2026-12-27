# 小店短链接

把长网址变短，发给客人。只要有 Node，不用装别的。

1. `cp .env.example .env`，填好 `LINK_SECRET`
2. `npm start`
3. 打开首页，第一次会让你设一个登录密码（至少 8 位）

接口：

- `POST /setup` `{"password"}` 设登录密码，只能设一次
- `POST /api/links` `{"password","url"}` 生成短链接，返回 `short`
- `GET /api/status` 看设好没有、有几条
