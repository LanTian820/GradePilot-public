# GradePilot v0.12.0

GradePilot 是面向五岳普通阅卷页面的 AI 智能辅助阅卷工具。通过 Chrome 扩展与 Windows 本机组件协同工作，管理评分细则、识别答题区域、生成 AI 评分建议，并在满足条件时辅助填分和提交。

> **默认仅提供建议。** 自动提交会写入正式成绩，必须经教师逐批确认。本版本的自动填分、提交和换卷仅在离线模拟环境中验证，不能据此认定在真实阅卷环境中完全可靠。

## 下载

- [GradePilot v0.12.0 正式版安装包](https://github.com/LanTian820/GradePilot-public/releases/tag/v0.12.0)：在 Assets 中下载 `GradePilot-v0.12.0-windows.zip` 并完整解压。
- [安装与快速使用教程](docs/INSTALLATION.md)：从零安装、配置模型、首次连接、开始阅卷、升级和排错。
- [完整功能手册](code/README.md)：评分细则、PDF 导入、连续阅卷、复核及异常处理。

安装包不包含个人配置、API 密钥、考试原件、答卷图片或现成 Python 环境。请使用自己的模型账户与经授权的评分资料。

## 核心功能

| 功能 | 说明 |
| --- | --- |
| AI 评分建议 | 基于教师提供的答案和细则，调用兼容 Chat Completions 的视觉模型 |
| 细则库 | 按考试、学科和题号管理，并核对满分和评分步长 |
| PDF 导入 | 本机提取答案、分值和采分点，经教师校对后保存 |
| 连续阅卷 | 核对接口记录、密号、图片地址及截图，避免误用旧答卷 |
| 自动填分与提交 | 明确授权后逐批启用，异常、低可信度和不确定结果转人工复核 |
| 本机服务 | 安装后由 Chrome 按需启动 Python，无需手动常驻运行 |

## 快速安装（Windows + Chrome）

1. 安装 Google Chrome、Python 3.10 或更新版本（确保 `python.exe` 可运行）；确保系统具备 .NET Framework 4 的 C# 编译器。
2. 将 ZIP 完整解压到固定目录，在 Chrome 的 `chrome://extensions` 开启开发者模式，选择「加载已解压的扩展程序」，指向解压后的 `code` 文件夹，复制扩展 ID。
3. 将根目录的 `config.example.ini` 复制为 `config.ini`，填写自己的 HTTPS 接口地址、API 密钥、支持图片输入的模型名及扩展 ID。
4. 关闭旧版助手窗口，双击 `Install.cmd`，完成当前 Windows 用户的本机组件注册。
5. 打开扩展，确认显示「本机已连接」，先使用本机自检和建议模式，不要直接在正式答卷上试验自动提交。

常规评分仅使用 Python 标准库。PDF 导入另需 PyMuPDF；扫描版需 Windows 简体中文 OCR。具体操作见[安装教程](docs/INSTALLATION.md)。

## 数据与隐私

本机组件保存去重摘要、细则库及复核记录；模型请求会发送裁剪后的答题图片、题号、分值、标准答案及细则，可能产生 API 费用。请确认学校及平台允许相关处理，使用符合数据管理要求的服务，并避免上传可识别学生身份的内容。

`config.ini` 为明文配置，切勿分享、截图或提交。仓库仅使用空白配置模板和虚构测试数据。提交问题时请先去除账号、密钥、密号、学生答案、考试信息及其他个人数据。

## 开发与离线测试

| 路径 | 用途 |
| --- | --- |
| [code/](code) | Chrome 扩展、评分服务、PDF 识别 |
| [native/](native) | Windows 本机消息启动器、安装脚本 |
| [tests/](tests) | 模拟数据与离线回归测试 |
| [docs/](docs) | 安装使用教程 |

从源码仓库根目录运行以下离线测试（需要 Python、Node.js，浏览器模拟测试需 Chrome）：

```powershell
python -B -m unittest discover -s tests -v
Get-ChildItem tests -Filter *.js | ForEach-Object {
    node $_.FullName
    if ($LASTEXITCODE) { throw $_.Name }
}
python -B tests/offline_browser.py
```

无需填写真实密钥，不连接真实五岳阅卷环境。

## 反馈

如遇安装失败、页面变化或评分异常，请在 GitHub Issues 中描述软件版本、操作步骤、错误提示和可复现的模拟示例，不要附上个人配置或考试材料。

GradePilot 是独立辅助工具，不代表五岳或任何模型服务商；AI 评分结果需由教师负责审核。
