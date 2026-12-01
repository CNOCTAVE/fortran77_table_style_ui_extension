# FORTRAN 77 固定格式表格（fortran77-table-style-ui）

一个 VS Code 扩展：把编辑区显示为 FORTRAN 77 的 **80 列固定格式表格**（带列号表头），并对列格式错误着色提示。

此插件并非模拟真实的 Fortran 卡片，而是给程序员一个直观提示 FORTRAN 77 固定列格式的工具。

## 功能特性

- **80 列固定格式表格**：两行表头（分区名称 + 列号 1–80），列宽随编辑器字体自适应，不受其他插件修改字体大小影响。
- **四个分区**：第 1–6 列行号、第 7 列续行标记、第 8–72 列核心代码、第 73–80 列注释/自定义序列号。
- **校验着色**：不支持的字符标浅红、所在行与列标深红；非法行号或行号非递增时行号标浅红、整行标深红；悬停鼠标可查看错误原因。
- **与 VS Code 联动**：校验结果同时显示在“问题”面板和编辑器波浪线中，可按配置关闭。
- **固定格式编辑语义**：按光标位置插入/删除字符并整体右移/左移；行满 80 列后溢出字符自动转入下一行或新建带续行标记的行；粘贴内容自动按 80 列折行。
- **多行选区**：鼠标拖动可跨行选中单元格，输入内容直接替换选区，行数自动增减，并合并为一个撤销步骤。
- **输入法支持**：中文输入法组合输入不会导致卡死。
- **导出图片**：表格右上角“导出图片”按钮，选择位置与文件名后导出 PNG。
- **撤销/重做**：Ctrl+Z / Ctrl+Y（或 Ctrl+Shift+Z）由 VS Code 统一处理。

## 安装

要求 VS Code 1.75.0 或更高版本。

通过仓库中的 VSIX 文件安装：

```bash
code --install-extension fortran77-table-style-ui-0.1.0.vsix
```

也可以在 VS Code 扩展视图中选择“从 VSIX 安装...”，然后重新加载窗口（`Ctrl+Shift+P` → `Developer: Reload Window`）。

源码安装：

```bash
npm install -g vsce
vsce package
# 在 VS Code 中右键点击生成的 .vsix 文件安装
```

## 使用方法

打开 `*.f`、`*.for`、`*.f77`、`*.F`、`*.FOR`、`*.F77` 文件时，默认以表格视图打开；也可通过命令面板执行 **FORTRAN77: 以 80 列固定格式表格打开**（`fortran77.openTableView`），或点击编辑器标题栏右侧的表格图标。

表格内常用操作：

| 操作 | 说明 |
| --- | --- |
| 方向键 / Tab | 在单元格间移动（Shift+Tab 反向） |
| Enter | 插入新行：无续行标记、行号递增，光标后的字符移到新行代码区 |
| Ctrl+Z / Ctrl+Y | 撤销 / 重做（Ctrl+Shift+Z 亦可重做） |
| 鼠标拖动 | 选中一个或多个单元格，可跨行，输入即替换选区 |
| 粘贴 | 从当前列开始填入，超出 80 列的字符自动折到续行 |
| 导出图片 | 点击表格右上角按钮，导出 PNG 到指定位置 |

示例程序见 [`example.f`](example.f)：

```fortran
00010  PROGRAM DEMO                                                     NOTE0001
00020  INTEGER I, SUM, A(10)                                            NOTE0002
00060  SUM = SUM + A(I) + I*I + I*I*I +                                 NOTE0006
      1I*I*I*I                                                          CONT0006
00100  END                                                              NOTE0010
```

## 配置项

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `fortran77.strictCharacterSet` | `false` | 严格模式：`true` 时小写字母也视为不支持的字符；默认允许小写 |
| `fortran77.checkIdentificationField` | `false` | `true` 时同时校验第 73–80 列（注释/序列号区）；默认只校验第 1–72 列 |
| `fortran77.showProblems` | `true` | 是否把校验结果显示在 VS Code 问题面板和编辑器波浪线中 |

## 校验规则

1. 第 1–72 列出现 FORTRAN 77 字符集之外的字符：该字符标浅红，所在行与列标深红。字符集为 `A-Z`、`0-9` 以及 `= + - * / ( ) , . ' : $` 和空格；小写字母默认允许。
2. 第 1–6 列不是合法行号（整段空白或 1–6 位数字）：行号区标浅红，整行标深红。
3. 行号非严格递增（相等也算非递增）：只标记第一个非递增的行号，行号标浅红、整行标深红。
4. 其它提示：超过第 80 列为警告（固定格式会截断该行）；第 7 列非空表示本行为上一行的续行（提示信息）。

## Documentation

Check out document: [fortran77_table_style_ui_extension Document](https://cnoctave.github.io/fortran77_table_style_ui_extension/index.html)

## How to translate fortran77_table_style_ui_extension Document into another language
In ./docs directory, index.html is zh-CN simplified Chinese document.
For example, if you want to translate document into English.
1. Copy index.html as another document with different language code as filename,
   for example, en-US.html.
2. Translate en-US.html into English.
3. PR to fortran77_table_style_ui_extension.
