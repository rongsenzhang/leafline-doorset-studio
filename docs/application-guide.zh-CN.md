# Leeds × Decrobond KTP 岗位与 Leafline v1.0

[在线演示](https://rongsenzhang.github.io/leafline-doorset-studio/) · [英文项目首页与逐项职责对照](../README.md) · [技术路线](technical-route.md)

## 你申请的是怎样的岗位

Knowledge Transfer Data Scientist（CSRIS1410）由 University of Leeds 聘用，主要在 West Yorkshire 的 Normanton 厂区办公。全职、32 个月，年薪 £32,000–£42,000。招聘页标注 2027 年 1 月 6 日截止，Leeds 的通用申请说明将当日英国时间 23:59 定为截止时间。个人发展预算 £5,333，可用 10% 工作时间进行个人发展。[招聘原文](https://jobs.leeds.ac.uk/vacancy.aspx?ref=CSRIS1410) · [大学申请说明](https://jobs.leeds.ac.uk/display.aspx?id=1253&pid=0&tabId=230)

日常工作从一笔询价开始。建筑师交来的平面图能说明门的位置，门表给出数量与尺寸，规格或现场变更可能提出新的防火、隔声或五金要求。你要跟估算、销售、技术合规和生产人员把这些材料对齐，只对有足够依据的范围报价，同时记录需要向客户澄清的事项。学术端还要求你证明哪些自动化方法有效、什么情况下会失效，以及如何把系统交给企业长期维护。[Candidate Brief，第 2–5 页](https://jobs.leeds.ac.uk/Org/AdditionalInfo.aspx?ref=CSRIS1410&report=1)

硬性条件包括相关硕士或博士，计算机视觉、Web/App、AI 与机器学习知识，至少一种相关技术方向的经验（如 NLP、LLM、RPA 或低代码），Python 或 R，以及数据库经验。还要求能开发、测试和评估自动化流程与规则，独立管理项目，为技术与业务人员解释结果，并与学术和产业伙伴合作。制造或工程应用、CAD 或技术文档、合规验证、产业研究和业务转型经验是加分项。学历、既往经历和合作成效仍需从自己的履历举证。[完整任职条件](role-and-evidence.md)

## 公司靠什么业务赚钱

Decrobond 为商业建筑和室内装修项目制造定制内装产品。一条线是木门、成套门组和玻璃隔屏，另一条线是卫生间隔断、集成给排水系统（IPS）、盥洗台和装饰板。公司提供设计支持、估算、制造及交付。此次 KTP 明确聚焦防火和隔声木门组。Lowry House 项目能说明商业压力，客户对 DP Performance 门组及配套五金提出 15 天周转要求；该数字指客户要求，无法据此推算报价时间。[公司工艺](https://decrobond.co.uk/about-us/our-processes/) · [Lowry House 案例](https://decrobond.co.uk/projects/lowry-house-manchester/)

核查覆盖六份 XML 站点地图列出的 59 个独立页面及其直接链接的 30 份不同 PDF，并查看了公开 LinkedIn 内容。直接对标的是 Ahmarra、Pendle Doors、JELD-WEN UK。Ahmarra 的规格工具已经能选择尺寸、防火、隔声等字段，JELD-WEN 发布 DWG/PDF 规格资源。软件侧 Joinerysoft 已有门表导入、价格表和商业门组工作流。Leafline 的演示重点因此放在报价前的资料矛盾、原文出处及暂停原因。卫生间线另查了 Venesta 和 Cubicle Centre。[公司审查范围与逐项竞品证据](company-and-market.md)

## 两位指导人会从什么角度看

**Dr Manish Shukla** 是本项目首席研究员，有制造工程和运营管理背景，其公开工作包括模型对基线的比较、实施障碍研究以及追溯流程。可以向他演示同一批图纸上的误检、漏检，再解释为什么只看算法准确率不足以判断估算团队是否节省时间。[Leeds 项目记录](https://business.leeds.ac.uk/departments-analytics-technology-operations/dir-record/research-projects/2629/knowledge-transfer-partnership-with-decrobond-limited) · [个人学术主页](https://business.leeds.ac.uk/departments-analytics-technology-operations/staff/2160/dr-manish-shukla)

**Alistair Williams** 的招聘头衔是 Head of Commercial Operations，公司团队页将他列在 Operations。对他适合演示一个能交接的决定：为什么 D02 的价格没有进入小计、谁去问客户、修改原文后怎样重新核算。公开资料支持这个商业视角；我们没有证据确认他的私人审美、惯用技术栈或 AI 供应商偏好。[公司团队](https://decrobond.co.uk/about-us/our-people/) · [两位指导人的研究资料与设计依据](supervisor-research.md)

## 第一版怎么走

1. 打开 **Workspace → Drawing review**，选择 D02。门表第 3 行是 FD30S，规格第 2 行是 FD60S。看原文、平面位置和负责复核的角色。
2. 在 **Budget draft** 给 D02 输入自己的费率。页面能算出一笔金额，但该行仍被排除在内部预算小计外。切到 D01，输入六项费率，查看材料、人工、加成和可导出的小计。
3. 回到 D02，使用 **Revise source text** 修改教学规格，写明模拟澄清的依据。系统保留上一版来源和费率，重新检查并要求给新版定价。
4. 在 **Handover** 下载澄清清单或 JSON。用 [Python 和 SQLite 指南](../research/README.md) 检查具体哪一行仍有问题，以及这次变更留下了什么记录。
5. 在 **Methods** 比较视觉算法和基线，试一条分类器判错的客户询问；在 **Field notes** 看 Decrobond 自己的 DX+ 页面为何值得人工核查。

## 技术路径与第一版边界

浏览器读取 PNG/JPEG、CSV、TXT，按像素识别开启弧线和门扇，再提取规格字段、按门号匹配、检查来源冲突并计算逐行材料与人工。自带平面图用已知标签位置关联门号；访客图纸只生成候选位置，由人确认、排除或补点。文本支持明确的字段格式和有限的英文句式。Python 复现四类来信分派模型并把交接记录保存到 SQLite。静态前端发布在 GitHub Pages，访客文件在本地浏览器处理，v1.0 可免密钥使用。[实现路线](technical-route.md) · [规则与报价口径](rules.md)

五张挑战图和 14 个标签上，改进的视觉方法找对 11 个，误检 2 个，漏检 3 个。来信分派在 24 条单独留出的教学来信中分对 20 条，基线分对 6 条。这些数据都来自项目自编样例。实际的图纸识别率、报价节省工时、配置合规性、企业系统集成和员工接受程度，需在获准使用的真实项目上验证。仓库给出了分阶段试点和交接办法。[视觉评测](../vision/README.md) · [试点与知识转移](pilot-and-transfer.md)
