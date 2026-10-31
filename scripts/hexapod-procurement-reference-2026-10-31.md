# 六足机器人外购件选型报价

> 历史高价参考，不是活动采购方案。用户现已明确外购≤1000元且需爬每级300mm高台阶；千元平地草案也已否决。最新要求和差距见 `hexapod-stairs-300mm-budget.md`。

核价：2026-10-31（中国标准时间）；对应「六足蜘蛛机器人 · 300mm楼梯版」，6腿×3关节。只记录外购件，3D打印零件、耗材与打印费用不记录。逐件清单见同目录 `hexapod-procurement.json`，项目外购面板已同步型号、数量、来源及报价。

## 报价结论

有价格的7项参考小计 **11,682.19元**，其中18只STS3250海外零售折算7,802.19元，其余人民币标价合计3,880元。另有13项待询价，不含运费和进口税费，**不是整机到手总价**。未查到的价格记null/待询价，不能以零元计入。国内舵机批量价尚未取得。

| 外购件 | 候选规格 | 数量 | 查得单价 | 参考小计 |
|---|---|---:|---:|---:|
| 总线舵机 | 飞特STS3250，12V，TTL，额定16kg·cm，堵转50kg·cm | 18只 | US$64.99，约¥433.46 | ¥7,802.19 |
| 金属舵盘 | 配套25T/5.9mm铝舵盘，M3中心螺钉，先核对是否附送 | 18只 | 待询价 | 待询价 |
| 支撑轴承 | 暂按625-2RS（5×16×5mm），复核销轴和轴承座 | 24只 | 待询价 | 待询价 |
| 肩轴及隔套 | 5mm工作轴径、M3端锁，长度按连杆净距 | 12套 | 待询价 | 待询价 |
| 舱体支柱 | M4内螺纹金属隔离柱，长32mm | 8只 | 待询价 | 待询价 |
| 深度相机 | Luxonis OAK-D-Lite USB3，优先固定焦，确认含BMI270版本 | 1台 | ¥2290 | ¥2290 |
| 机身IMU | 微雪10 DOF IMU Sensor (D)，ICM20948 | 1块 | ¥118 | ¥118 |
| Linux主控 | Raspberry Pi 5 4GB | 1块 | ¥1299 | ¥1299 |
| 散热器 | Raspberry Pi 5 Official Active Cooler | 1套 | ¥38 | ¥38 |
| 系统卡 | 正品64GB microSD A2/U3，SanDisk Extreme或同级 | 1张 | 待询价 | 待询价 |
| 总线控制 | Waveshare Servo Driver with ESP32，SC/ST TTL协议 | 1块 | ¥80 | ¥80 |
| 动力电池 | 4S 14.8V 5000mAh高倍率LiPo，XT90；尺寸质量待核 | 1块 | 待询价 | 待询价 |
| 平衡充电器 | 4S LiPo平衡充电，带合规输入电源及XT90转接线 | 1套 | 待询价 | 待询价 |
| 舵机稳压电源 | 4S输入，12.0V，目标连续≥40A/短时≥80A，保护及回馈瞬态处理 | 1套 | 待询价 | 待询价 |
| 计算降压电源 | DFRobot 6~14V转5V/8A，接稳压12V母线 | 1块 | ¥55 | ¥55 |
| 配电及总线线束 | 六腿星形电源注入、XT90、主/支路保险、端子和合适线径 | 1套 | 待询价 | 待询价 |
| 总电流采样 | 100A霍尔或分流器及隔离/3.3V兼容ADC | 1套 | 待询价 | 待询价 |
| 急停回路 | 自锁常闭按钮、直流额定接触器、手动复位防自动重启 | 1套 | 待询价 | 待询价 |
| 紧固件 | M3/M4螺钉、锁紧螺母、垫片、热熔铜嵌件，长度实装核对 | 1套 | 待询价 | 待询价 |
| 辅料 | 电池绑带2条、护套、扎带、热缩管、短USB3 A-C线，核对附送件 | 1套 | 待询价 | 待询价 |

## 动力选型条件

**STS3250是单腿试验及价格对照候选，暂缓18只批量采购。** 可先购3只做单腿负载与温升试验，海外参考折算1,300.37元，另加单腿支撑、电源、运输。不能用堵转50kg·cm代替额定16kg·cm。

- 厂家额定16kg·cm≈1.57N·m，额定电流1.4A，堵转4.2A，74.5g；本体45.22×24.72×35mm、25T/5.9mm。现模型48×32×46mm只为包络，安装耳、花键和支承轴未匹配，不能承诺直接装配。
- 现姿态大腿175mm，胫节302mm，髋至足端水平距离约317mm。三足均分静载、忽略腿自重及冲击时，髋俯仰扭矩约为 `整机质量kg × 317 / 30 kg·cm`。3kg整机约31.7kg·cm/髋，已约为额定两倍。此为静载筛选，不是动力学验收。
- 该姿态按额定值反推静载整机质量上限约1.51kg，18只舵机自身已1.341kg。须缩短支撑力臂、重分负载或换更高连续扭矩执行器；整机质量/步态未定前，不虚报更高功率型号已选定。
- 现有 `simulation/hexapod/train_stairs.py` 使用机身4.2kg、附件0.03kg、六腿各0.67kg，总计8.25kg的仿真质量，偏航限矩6N·m、髋/膝限矩15N·m。15N·m是仿真执行器力矩限制，不是已查到的舵机连续扭矩；约为STS3250额定值9.6倍、堵转值3.1倍。按8.25kg和317mm静态姿态，髋关节仅分担整机支撑反力就约8.56N·m，未计腿自重力矩/冲击，故STS3250不能声称满足此仿真方案。若保留现有体量，应另询更高连续扭矩的关节执行器，质量、电压、孔位和价格都需重新联选。
- 18只额定/堵转电流分别为25.2A/75.6A。40A/80A是电源选型目标，最终按实测占空比、线束额定值和保险确定，不能通过一个舵机插头/控制板DC座承载整机电流。
- 4S满充16.8V不得直连12V舵机或6~12V控制板。12V稳压、欠压截止、回馈能量处理及热设计必须一起验证。急停按钮只控制直流接触器回路，驱动与计算分支分开。
- 24只轴承数量沿用旧清单，12套肩轴为暂定补充数量，出工程图后复核。肩轴工作面必须光滑，不用螺纹段接触轴承内圈。新增8只M4×32支柱来自现模型实数。

## 计算与传感器条件

- Luxonis当前资料称OAK-D-Lite含BMI270，早期Kickstarter版没有；微雪商品描述也有“没有IMU”的旧文字。下单必须确认具体硬件版本和实机枚举，不能仅按名称判断。无相机IMU版本不能直接满足视觉惯性SLAM。机身ICM20948用于姿态，不视为相机硬同步替代。
- OAK-D-Lite微雪价格接口提示“产品到货后发出”，非保证现货。树莓派报价为当天查得价，4GB ¥1299、8GB ¥1739，8GB未计入；可先用已有电脑验证SLAM再决定主控。
- 普通5V/8A模块没有USB-C 5A电源能力通告。Pi5须正确配置大电流供电/外设限流，或给相机独立供电；验证无欠压、USB掉线后上机。模块散热、线损、接口需核对。
- 相机/IMU/ROS 2驱动、时间戳、内外参仍需联调。30cm要求是踏面深度或台阶高度尚未明确，本报价不代表已完成300mm高台阶爬越验证。

## 来源（2026-10-31读取）

- S1 飞特STS3250规格书（额定扭矩、电流、花键、尺寸）：https://www.feetech.cn/Data/feetechrc/upload/file/20240120/6384135881578380868917773.pdf
- S2 BABSCO STS3250：US$64.99，读取时显示28 Available，仅作海外参考。https://shop.babsco.com/feetech-sts3250-50kg-heavy-duty-smart-servo
- S3 微雪OAK-D-Lite：¥2290，https://www.waveshare.net/shop/OAK-D-Lite.htm ；价格接口 https://api.waveshare.net/api/v1/goods/1562
- S4 微雪ICM20948：¥118，https://www.waveshare.net/shop/10-DOF-IMU-Sensor-D.htm ；https://api.waveshare.net/api/v1/goods/27
- S5 微雪Pi5 4GB：¥1299，https://www.waveshare.net/shop/Raspberry-Pi-5-4GB.htm ；https://api.waveshare.net/api/v1/goods/2173
- S6 散热器：¥38，https://www.waveshare.net/shop/Raspberry-Pi-5-Official-Active-Cooler.htm ；https://api.waveshare.net/api/v1/goods/2186
- S7 ESP32总线板：¥80，https://www.waveshare.net/shop/Servo-Driver-with-ESP32.htm ；https://api.waveshare.net/api/v1/goods/1553 ；技术资料 https://www.waveshare.net/wiki/Servo_Driver_with_ESP32
- S8 ExchangeRate-API：2026-10-31 00:02:31 UTC，1 USD=6.669566 CNY，https://open.er-api.com/v6/latest/USD 。展示折算非结汇价、非到手报价。
- S9 DFRobot 5V/8A降压：¥55，https://www.dfrobot.com.cn/goods-2971.html
- S10 Luxonis OAK-D-Lite IMU版本：https://docs.luxonis.com/hardware/products/OAK-D%20Lite

价格对照（不重复计入）：DFRobot ST3215 ¥129/只，18只¥2322，额定10kg·cm、堵转30kg·cm，不是本长腿机构等性能替代。https://www.dfrobot.com.cn/goods-4173.html 。微雪ST3025堵转40kg·cm，4只及以上¥437.8/只，18只¥7880.4，不能仅凭堵转扭矩判定可替代。https://www.waveshare.net/shop/ST3025-Servo.htm ；https://api.waveshare.net/api/v1/goods/2056

## 回写

运行 `node scripts/apply-hexapod-procurement.mjs` 将同一清单回写项目外购面板；覆盖前备份，仅更新purchased，不改模型几何。生成脚本也复用此清单，重建后不退回待选型。外部文件更新后在Feudal3D重新打开项目查看。
