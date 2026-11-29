<div align="center">

<img src="image/icon.ico" width="96" height="96" alt="ClassBroom" />

# ClassBroom

### 桌面顶端的教室工具

[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4?style=flat-square&logo=windows)](https://www.microsoft.com/windows)
[![License](https://img.shields.io/badge/license-MIT-64748B?style=flat-square)](LICENSE)

</div>

> [!IMPORTANT]
> ### AI 辅助生成 / AI-Assisted Project
> 本项目的部分代码、文档与界面由 **AI 辅助生成**，并经人工审查与测试

---

ClassBroom 是贴在桌面顶端的一条 92px 横条：左边今天课程，右边天气，底部一行自定义信息。不占任务栏，关闭后收进托盘。

<div align="center">

![](image/README/1793427994729.png)

</div>

## 功能

- **课程时间轴**：按实际时间等比例排列，当前课程高亮，临近下课变色
- **天气与预警**：和风天气 / Open-Meteo / WeatherAPI.com / OpenWeatherMap，支持预警标签
- **底部自定义信息**：占位符拼装倒计时、课程、气温等，点选插入
- **快速改课表**：拖动时间轨道调整，支持 JSON 配置导入导出与拖拽加载
- **周期与临时调课**：单双周及 1–8 周轮换；调课仅作用于指定日期，主页与设置均可见原课程
- **Excel 批量导入**：`.xlsx` / `.xls` / `.csv`，导入前预览影响范围
- **显示方案**：为特定日期分配主题、模块显隐与底部文案
- **六种主题**：默认、海洋蓝、森林绿、午夜深色、高对比度、纯黑白

## 开始使用

1. 下载并运行安装包
2. 点横条右侧齿轮进入设置，在「天气」页配置服务商（可搜索地区自动填经纬度）
3. 在「课程」页排好课表，点「保存并退出」

> 需要开机启动时，在设置的「更多设置」中勾选「开机自启」。

## 说明

- 轮换课表：选择周期与起始周一，2 周显示为 A/B 周，更长周期按第 1–8 周
- 临时调课：开启后对课程的修改仅作用于生效日期（默认今天）
- 日期显示统一为 `yyyy.MM.dd`，配置文件仍以 `yyyy-MM-dd` 保存以兼容导入导出
- Excel 列：星期、开始时间、结束时间、课程（可选：周次、备注）

## 许可

本项目基于 [MIT 许可证](LICENSE) 开源，可自由使用、修改与分发。
