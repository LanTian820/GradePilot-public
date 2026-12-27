# GradePilot
智能阅卷系统

用于五岳普通阅卷页面的 Chrome 扩展，配合 Windows 本机 Python 组件，管理评分细则、核对答题区域并生成 AI 评分建议。

**默认只给建议。** 自动提交需要逐批确认，会写入正式成绩。当前版本的填分和提交只在模拟页面验证过。启用前请确认平台规则和考试授权，并由阅卷负责人核对评分结果。

## 功能

- 从中文答案 PDF 提取整题、小问和采分点，核对分值后由教师审核入库。
- 按考试、学科和题号匹配细则，并核对满分和步长。
- 连续阅卷时比对接口记录、密号、图片地址和截图。结果不确定时暂停。
- 将异常任务保存到本机人工复核队列。发送评分请求后不会自动重发。

## 在 Windows 上安装

1. 将项目放在固定目录，准备 Google Chrome、可通过 python.exe 运行的 Python 3.10 或更高版本，以及 .NET Framework 4 编译器。
2. 在 Chrome 扩展管理页开启开发者模式，选择「加载已解压的扩展程序」，指向 [code](code) 文件夹，复制扩展 ID。
3. 在项目根目录将 [config.example.ini](config.example.ini) 复制为 config.ini，填写扩展 ID、HTTPS 接口地址、服务密钥和支持图片的模型名。接口需兼容 Chat Completions。
4. 双击 [Install.cmd](Install.cmd)，为当前 Windows 用户注册本机组件。打开扩展后按需启动，无需单独运行 Python。

常规评分只使用 Python 标准库。PDF 导入需安装 PyMuPDF，扫描件还需 Windows 简体中文 OCR。详见[安装、阅卷及异常处理手册](code/README.md)。

## 数据和隐私

评分时会向配置的服务商发送裁剪后的答题图片、题号、分值、标准答案和细则，可能产生费用。请先确认内容可用于外部模型。PDF 识别、细则库和复核记录保留在本机。

config.ini 为明文配置。切勿提交密钥、学生答卷、考试原件、实际接口响应或含个人信息的截图。报告问题时请使用虚构示例。

## 开发和测试

| 路径 | 用途 |
| --- | --- |
| [code/](code) | Chrome 扩展、评分服务与 PDF 识别 |
| [native/](native) | Windows 本机消息启动器与注册脚本 |
| [tests/](tests) | 使用模拟数据的离线回归测试 |

在项目根目录使用 Python 和 Node.js 运行测试。无需配置模型密钥，无需访问阅卷网站。

```powershell
python -B -m unittest discover -s tests -v
Get-ChildItem tests -Filter *.js | ForEach-Object {
    node $_.FullName
    if ($LASTEXITCODE) { throw $_.Name }
}
```

在已安装 Chrome 的 Windows 电脑上，可额外运行本地模拟表单测试。

```powershell
python -B tests/offline_browser.py
```
