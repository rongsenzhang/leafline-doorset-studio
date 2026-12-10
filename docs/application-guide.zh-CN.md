# Leeds × Decrobond KTP 岗位与 Leafline

[在线演示](https://rongsenzhang.github.io/leafline-doorset-studio/) · [英文项目首页与逐项职责对照](../README.md) · [技术路线](technical-route.md)

[查看 v2.4 逐项核对、v2.5 公开实测与企业数据清单](v2.5-audit.zh-CN.md)

## 从询价包走到跨团队交接

| 步骤 | 在网页里操作 | 怎样验证 |
| --- | --- | --- |
| 读文件 | 在 [Intake](https://rongsenzhang.github.io/leafline-doorset-studio/intake.html) 选 Vector PDF，打开 West Wing，比较 Rev B 和 C。也可以切换到 DXF、IFC 或 OCR 样例。 | 打开 D02 核对图纸位置、门表单元格和规格原句。OCR 结果带待人工核查提示。访客可上传自己的 PDF／Excel／TXT；其他三种格式由本地转换器生成读取记录。 |
| 查证据 | 在 [技术复核](https://rongsenzhang.github.io/leafline-doorset-studio/assembly.html) 选择 D08 或 D11，改变组件、安装条件或复核日期。 | 查看每条判断的责任人和文档页码。[公开登记表](https://rongsenzhang.github.io/leafline-doorset-studio/register.html) 保留了 IFCC 第 15 版第二页的 23 行及 25 个不同报告编号。 |
| 交接 | 在当前门项打开 [Team handover](https://rongsenzhang.github.io/leafline-doorset-studio/handover.html)，切换估算、技术和运营视图，记录原因并导出。 | 换一个浏览器打开二维码定位页，导入同一份追溯 JSON，核对项目、楼层、门号和历史。BOM 保留实际未知的料号和制造尺寸。 |
| 做实验 | 在 [运营试验](https://rongsenzhang.github.io/leafline-doorset-studio/trial.html) 调整候选门标记的首轮复核阈值、产能或成本，再载入示例对照表。 | 页面分别显示检测数量、情景估算和按项目／询价包配对的试点结果。自编对照数据可替换成获授权的匿名实际观测。 |

[逐层架构、各代版本和企业验证条件](blueprint.md)

## v2.0 招聘团队体验路线

1. 打开 [D02 客户澄清](https://rongsenzhang.github.io/leafline-doorset-studio/#case-D02)，对照 Rev B 门表、规格原文和图纸上的门号。D01 的 £220 已计入预算，D02 因 FD30S 与 FD60S 冲突而暂挂。
2. 依次点击 **Raise clarification RFI** 和 **Record reply and apply Rev C**，比较客户回复前后的门表。此时 D02 的估价要求已经明确，费用等待估算员重算。
3. 点击 **Recalculate provisional budget**，D02 的演示价为 £343.75，两樘门的内部暂估小计为 £563.75。下载预算 CSV、RFI CSV 和含四步决策记录的交接 JSON。拟选门组仍需技术审核。
4. 打开 [D05 五金校验](https://rongsenzhang.github.io/leafline-doorset-studio/#case-D05)，先看初始门扇为何超限，再将宽度和重量改为 1,100 mm 和 80 kg。清空重量或把宽度类型切换到结构洞口，观察系统向谁索取什么资料。

两条演示流程都在浏览器本地运行，D02 可用 **Restart this case** 从头体验。费率、询价和客户回复均为自编样例。D05 标出真实目录中的部件边界。

## v1.2 的三个入口

- [全量楼层目录](https://rongsenzhang.github.io/leafline-doorset-studio/swiss-catalogue.html)收录几何表的 13,905 个楼层组合键，共 454,855 条门洞记录。按楼层点击查看门洞图形和原始行号。三个带墙体与空间的教学楼层保留在原来的公开数据页。
- [完整 SQLite 数据库](https://github.com/rongsenzhang/leafline-doorset-studio/releases/download/v1.2.0/swiss-dwellings-v3-sqlite.zip)包含几何、模拟、位置和位置评级四张原始表的所有字段。下载约 1.03 GB，解压后约 3.04 GB。[来源、校验与查询示例](../research/swiss_dwellings/full-database.md)
- [FloorPlanCAD 全量核对](../research/floorplancad.md)覆盖更新版三个归档的全部 15,663 个图块，按图块内实例 ID 统计得到 41,165 个门标注实例。仓库公开汇总和复现程序；商业模型训练或生产系统需另行核清非商业标注及底图权利。
- [自定义询价](https://rongsenzhang.github.io/leafline-doorset-studio/#enquiry)与 D02 复核均使用 GPT-6.2 Sol。所有访客每天共享 30 次自定义询价生成机会，于 UTC 00:00 重置；跨日和跨版本可持续使用。公开样例的缓存与自定义询价分开计算。

## 岗位演示

从 [D02 商业复核](https://rongsenzhang.github.io/leafline-doorset-studio/#opening-D02) 进入，先比较两份来源，再查看报价为什么暂缓。原始 West Wing 案例提供可选的 OpenAI 复核，帮访客起草澄清问题或交接问题，并显示源文件行号。浏览器只发送对应的公开样例门号和任务类型。上传的图纸、报价和笔记保留在本地。访客能区分现场生成和之前生成的缓存回复。

在[询价原文提取](https://rongsenzhang.github.io/leafline-doorset-studio/#enquiry)中，可以编辑一段 20–600 字符的非保密英文询价。勾选同意并提交后，服务才把这段文字发给 OpenAI。系统要求每条字段引用输入中的具体片段，并显示当前要求、旧要求或待确认。所有字面 FD 等级另做一次扫描，避免模型漏掉关键改版；报价与暂停规则仍由工作台控制。页面还保留了公开范例的实测记录，可以免调用查看。

[公开数据页](https://rongsenzhang.github.io/leafline-doorset-studio/evidence.html) 的三个瑞士楼层取自 Swiss Dwellings v3，分别保留 19、15、51 个门洞。门洞来自源数据标注，每条记录可追溯到原始 CSV 行；它们没有给出英国防火等级、门组隔声证据或供应商价格。FloorPlanCAD 区域可对访客合法持有的带标注 SVG 做本地计数。用作者分发的测试图块独立核对，两种读取方式均得到 8 个单开门、3 个双开门和 2 个推拉门实例。站点保留汇总数和复现步骤，底图由原权利人控制。[FloorPlanCAD 核对记录](../research/floorplancad.md)研究评审可以从首页直接进入 Methods，对照基线、漏检和真实数据的适用范围。[数据来源和许可](../research/swiss_dwellings/README.md)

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

## 32 个月怎样验收

以下是申请人建议的工作计划。招聘材料给出合作期限及职责，具体里程碑、样本数和验收阈值应由 Leeds 与 Decrobond 在项目开始后共同确定。[岗位逐项对照](role-and-evidence.md) · [试点方案](pilot-and-transfer.md)

| 月份 | 与谁做什么 | 可以交付的证据 |
| --- | --- | --- |
| 1–4 | 跟随销售、估算、合规和生产走完历史询价，确认使用许可、交接点和签字权限 | 按询价复杂度分层的人工基线，区分实际操作工时和客户等待时间 |
| 4–13 | 配对建筑图、门表、规格、现场变更和历史报价，让两位评审独立标记冲突 | 可追溯的版本对、字段词典、标注分歧及裁决记录；按项目划分训练集和测试集 |
| 7–17 | 在留出项目上比较图文匹配方法，并验证受控装配评估和适用范围 | 每个门洞的误检漏检、各字段的准确性、漏掉的冲突，以及人工复核分钟数 |
| 14–23 | 接入获准的门组成套证据、费率和成本规则，和人工估算并行出预算 | 逐行价差解释、漏项、暂停原因和人工批准轨迹 |
| 20–28 | 由四个业务团队在受控项目中试用，比较返工、误放行、复核时间及维护成本 | 分层试点报告、异常清单、修订后的角色和工作流程 |
| 26–32 | 完成培训与维护移交，演练资料撤回、旧报价复现和服务故障恢复 | 具名业务及技术负责人、运维手册、复测记录和持续使用指标 |

## 哪些数据能回答哪些问题

| 问题 | 可用数据与实际用途 | 进入企业试点时还需要什么 |
| --- | --- | --- |
| 门洞在哪里、同一层有多少个？ | Swiss Dwellings 几何标注可用作参照，三个发布楼层逐门追溯。 | 在英国商业建筑图上独立标注，覆盖比例尺、图层、扫描质量和改版。 |
| CAD 图元属于哪一类门符号？ | FloorPlanCAD 有六类门符号，可研究符号类别和实例分组。公开演示提供本地读取工具。 | 根据 dataset 的非商业标注条款和底图权属，落实工业用途的授权。 |
| 客户究竟要求哪种性能？ | 公开演示用自编门表、两份冲突来源和可编辑非保密询价演示提取。 | 有权使用的配对门表、规格、RFI 及修订历史，附技术人员的裁决。 |
| 这套门能否按该配置制造，应报多少钱？ | 演示只计算访客输入的费率，保留暂缓行。瑞士住宅的环境噪声指标也不能当作门组的实测隔声等级。 | 与具体配置相符的测试或评估范围、现行部件及人工费率、审批记录，以及同口径历史报价。 |

[Swiss Dwellings v3 数据字典与许可](https://zenodo.org/records/7788422) · [FloorPlanCAD 数据与条款](https://floorplancad.github.io/#license)
