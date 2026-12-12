# Fenix V3 to FSiPanel

把 Fenix V3 的 `.s3db` 导航数据库转换为 FSiPanel 可用的 `Navdata` 目录和独立 Windows 安装包。转换在本地完成，无需安装模拟器、SDK 或 FSiPanel 参考包。

[下载 Windows x64 版](https://github.com/shuozhang-shz/Fenix-V3-to-FSiPanel/releases/latest) · [查看 2612 核对结果](AIRAC2612-check.md)

## 快速开始

1. 在 Releases 的 **Assets** 下下载文件名以 `Windows-x64.zip` 结尾的压缩包。将整个目录解压到可写位置。
2. 双击 **Fenix-V3-to-FSiPanel.exe**。选择 Fenix V3 的导航数据库，也可以把 `.s3db` 文件拖入窗口。
3. 点击 **开始转换**。完成后点击 **打开结果目录**。每次转换都会创建独立目录，高级设置可更改输出位置。

| 输出 | 用途 |
| --- | --- |
| `FSIPANEL_2612.exe` | 可单独运行的导航数据安装包。示例中的 2612 会随输入周期变化。 |
| `Navdata` | 转换生成的六个文件，包含导航数据库、文本数据和周期说明。 |
| `conversion.json` | 本次转换的记录数和字段推算统计。 |

## 安装与恢复

关闭 FSiPanel 后运行生成的安装包，核对周期和目标路径。安装器会尝试识别 FSiPanel 主目录，也可以手动选择主目录或已有的 `Navdata` 目录。选择空文件夹可以先解压查看。

安装器校验文件后才切换目录。升级时，原有数据保存在同级的 `Navdata.backup-日期-时间-随机标识` 目录。需要回退时，关闭 FSiPanel，将新目录改名，再把备份目录改回 `Navdata`。安装器不会修改官方更新管理器的索引或注册表。

## 使用范围

- 本工具仅供模拟飞行，不能用于真实导航。请自行提供有权使用的 Fenix V3 数据，并遵守数据许可。仓库和发布包均不包含导航数据。
- 已用 AIRAC 2612 进行离线核对。部分航路限制标志、ILS 参数和台站归属与参考数据仍有差异，尚未在 FSiPanel 客户端内完成试载。建议保留备份。
- 这是独立开发的非官方工具，与 Fenix Simulations、FSiPanel 和 Navigraph 无隶属关系。程序和生成的安装包均未数字签名。
- Windows x64 发布包内置 Node.js。请保留 `runtime`、`Installer.bin`、`format.json` 和脚本文件。第三方许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

## 从源码构建

适用于 Windows x64，需要 .NET Framework 4.8 的 C# 编译器和 Node.js 24。发布构建使用 Node.js 24.22.3。将 `node.exe` 放在 `runtime` 目录后，在项目根目录执行以下 PowerShell 命令。

```powershell
.\Build.ps1
.\runtime\node.exe --test .\test.cjs
```

也可以从命令行转换。

```powershell
.\runtime\node.exe .\Convert.cjs convert --db "D:\Navdata\input.s3db" --out ".\output"
```

`verify-input.cjs` 用于检查转换时打开的数据库。可选脚本 `compare-fields.cjs` 在转换完成后只读比较两套结果，日常转换不需要运行这两个脚本。
