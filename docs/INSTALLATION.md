# GradePilot v0.12.0 安装与快速使用教程

本教程适用于首次使用 GradePilot 的 Windows + Google Chrome 用户。无需学习编程，但需要自己的商业视觉模型 API 账户及经授权的评分资料。

## 1. 下载与解压

1. 打开 [v0.12.0 正式版](https://github.com/LanTian820/GradePilot-public/releases/tag/v0.12.0)。
2. 在 Assets 下下载 `GradePilot-v0.12.0-windows.zip`。如需核验下载完整性，可在 PowerShell 运行：
   ```powershell
   Get-FileHash .\GradePilot-v0.12.0-windows.zip -Algorithm SHA256
   ```
   将结果与 Release 中提供的 SHA-256 校验值对照。
3. 将压缩包**完整解压**到固定目录，例如 `D:\GradePilot`。请直接使用解压目录内的文件，不要只复制 code 文件夹或在压缩包里运行安装程序。

解压后应能看到 README.md、Install.cmd、config.example.ini，以及 code、native、docs 文件夹。发布包不附带个人配置、模型密钥、学生答卷、考试材料或本机运行数据。

## 2. 准备运行环境

- Windows 与 Google Chrome。
- Python 3.10 或更高版本，在 PowerShell 中运行 `python --version` 确认可以找到 Python。正常评分不需要第三方 Python 包。
- Windows 自带的 .NET Framework 4 C# 编译器，用于首次安装本机消息组件。如果安装提示缺少编译器，请按系统管理要求安装或启用相应组件。
- 支持图片输入且兼容 Chat Completions 的 HTTPS API。请自行开通 API 和计费账户；ChatGPT 订阅不等于 API 额度。

如果需要 PDF 导入，请在安装本机组件所用的 Python 环境安装以下可选依赖：

```powershell
python -m pip install PyMuPDF numpy opencv-python
```

扫描版 PDF 还需在 Windows 语言设置中安装简体中文 OCR。不要为安装而关闭系统安全防护或绕过单位的脚本策略。

## 3. 安装 Chrome 扩展

1. 在 Chrome 地址栏输入 `chrome://extensions`。
2. 打开右上角「开发者模式」，点击「加载已解压的扩展程序」。
3. 选择解压目录下的 **code** 文件夹。
4. 在扩展详情页复制扩展 ID（32 位小写字母）。建议将「AI 阅卷助手」固定到浏览器工具栏，方便打开。

## 4. 配置 AI 模型

在安装目录中，将 `config.example.ini` 复制为 `config.ini`。使用文本编辑器填写自己的参数，并以 UTF-8 保存：

```ini
[grading]
url = https://example.invalid/v1
apikey =
model =
extension_id =
```

| 字段 | 填写说明 |
| --- | --- |
| url | 自己的服务商 HTTPS API 基础路径或 Chat Completions 完整接口地址。示例域名不可使用。 |
| apikey | 自己的 API 密钥，不加 Bearer 前缀。 |
| model | 服务商提供的、支持图片输入的模型标识。 |
| extension_id | 第 3 步复制的 Chrome 扩展 ID。 |

**不要使用其他人的密钥，不要上传 config.ini。** 修改模型配置后，关闭并重新打开助手窗口。

## 5. 注册本机组件

1. 关闭旧版助手窗口，双击解压目录根部的 `Install.cmd`。
2. 等待安装输出提示注册成功。组件仅为当前 Windows 用户注册 Chrome Native Messaging。
3. 打开 Chrome 扩展，点击助手右上角连接状态。如果显示「本机已连接」，说明本机服务及配置可用。模型密钥及实际调用权限仍需由服务商确认。
4. 安装完成后，助手会按需启动 Python，无需手动运行 grader.py 或常驻终端。

## 6. 第一次使用

**先了解建议模式和本机自检。不要直接用正式成绩试验自动提交。**

1. 在经授权的阅卷环境中打开普通阅卷页；从扩展打开阅卷工作台。
2. 核对考试、学科、题号、满分、步长。首次填写参考答案与评分细则，或通过「管理细则库 → 导入 PDF」在本机导入并人工校对。
3. 点击「预览」，核对答题图是否完整、密号和细则是否匹配、图中是否含身份信息。可先展开「本机自检」，检查换卷识别，不调用模型、不填分或提交。
4. 选择「单份建议」或「连续建议」，由教师复核 AI 返回的分数、理由和采分点，并自行处理成绩。
5. 若使用经授权的自动模式，先关闭网站自己的自动提交开关，确保得分框为空，再在工作台选择「自动评分并提交」，核对本批数量并明确确认。遇到任何不一致、不确定或人工操作，暂停后按密号核对网站记录。正式环境的自动填分和提交尚未完成真实端到端验证。

每次模型请求可能产生费用。评分准确性不能由模型自报可信度保证。已发出的请求可能计费，已点击的提交无法撤回；暂停后不得盲目重复提交。

## 7. 常见问题

| 问题 | 处理方法 |
| --- | --- |
| python.exe 无法运行 | 安装 Python 3.10+ 并加入 PATH，重新打开终端后验证版本。 |
| 组件未连接 | 检查扩展 ID 与 config.ini 一致、Python 可运行；关闭助手后重新运行 Install.cmd，再打开扩展。 |
| API 错误 | 核对 HTTPS 地址、模型是否支持图片、服务商权限和账单；不要贴出密钥。 |
| PDF 导入失败 | 检查文件未加密、最多 8 MB 且不超过 20 页；按第 2 节安装可选依赖及中文 OCR。 |
| 找不到答题区域或表单 | 页面布局、考试编号、密号或图片可能不匹配。停止自动操作，人工核对，不要绕过校验。 |
| 提交结果不明 | 暂停，核对原答卷、已填写分数及网站提交记录；不得直接再点一次提交。 |
| 修改 config.ini 后无变化 | 关闭全部助手窗口后重开，重新建立本机连接。 |

## 8. 升级与卸载

升级前先暂停阅卷、关闭助手窗口，谨慎保留自己的 config.ini。将新版文件放在原有固定目录，避免更改扩展 ID；在扩展管理页重新加载扩展并运行 Install.cmd。移动目录、更换 Python 或扩展 ID 后也需要重新注册。保留原有细则前请另存重要资料，扩展卸载或更换 ID 可能导致本地记录不可用。

要取消本机组件注册，关闭助手窗口，在安装目录运行：

```powershell
.\Install.cmd -Remove
```

这一步保留本机文件和去重数据。如果还需要移除 Chrome 扩展，请在扩展管理页操作，确认不再需要细则或复核记录后再清理。

详尽的功能与异常处理说明见[完整手册](../code/README.md)。
