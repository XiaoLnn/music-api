# 音乐代理
将本目录内容上传到独立 GitHub 仓库，在 Vercel Import Project，Framework Preset 选 Other，部署。默认允许 https://xiaolnne.shop；其他域名通过 PAGES_ORIGIN 环境变量逗号分隔配置。部署后将域名填入前端 index.html 的 nie-api。测试 /api/music?action=duck 及 /api/music?action=search&source=qq&q=晴天 。上游可用性未验证。
