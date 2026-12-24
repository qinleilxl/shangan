"""判断推理按设问、解析中的解题方法和题目结构分类。"""
import re


def _definition(stem, ask, analysis):
    if re.search(r'典型例证|例证与定义|符合定义的例证', stem):
        return '例证与定义匹配'
    # 多定义题的解析经常按「甲：……；乙：……」分别提取关键词。
    head = re.split(r'第二步|A项|[AＡ][、.．：:]', analysis)[0]
    if (re.search(r'多定义|每个定义|各个定义|[两二三四]个定义', head[:70])
            or len(re.findall(r'是指|指的是|定义为', stem)) >= 2
            or len(re.findall(r'[；;。\n][^；;。：:“”]{1,22}[：:]', head)) >= 2):
        return '多定义辨析'
    if re.search(r'不属|不符合|不包括|不能|未能|没有|不涉及|不体现|不具备|错误|有误|不(?:正确|准确|合理|恰当|属于|构成|是)|未体现|无关', ask) or '选非' in analysis:
        return '单定义选非'
    return '单定义选是'


def _analogy(stem, analysis):
    if '相当于' in stem or re.search(r'对于[(（]', stem):
        return '填空类比'
    # 排除逐项分析中对干扰项的描述。
    head = re.split(r'第二步|A项|[AＡ][、.．：:]', analysis)[0][:230]
    rules = (
        ('近反义关系', r'近义|反义|同义|词义.{0,5}(?:相近|相反)|意思.{0,4}(?:相近|相同|相反)'),
        ('比喻与象征', r'象征|比喻|比作|喻指|喻为|引申义|借代|双关'),
        ('语法关系', r'动宾|主谓|主宾|偏正|谓宾|语法关系|定语|状语'),
        ('包容关系', r'种属|属种|包含|包容|组成(?:部分|关系)|构成关系|整体与部分|部分与整体|是.{1,16}的一种'),
        ('并列与交叉', r'并列|交叉|矛盾|反对关系|并行关系'),
        ('因果与顺序', r'因果|先后|时间顺序|时间的顺序|必要条件|充分条件|因而|原因.{0,15}结果|导致|因之'),
        ('对应关系', r'对应|功能|原材料|工具|原料|作用|地点|方式目的|场所|用途|职业|产地'),
    )
    for skill, pattern in rules:
        if re.search(pattern, head):
            return skill
    return '三词类比' if len(re.findall(r'[：:]', stem)) >= 2 else '两词类比'


def _figure(stem, analysis, tag):
    clue = tag + analysis[:220]
    shape = stem + clue
    if re.search(r'截面|剖面|切面图|一刀切|剖切', shape):
        return '截面判断'
    if re.search(r'三视图|[主侧正左右后仰俯]视图|从.{0,6}(?:向下|往下|正面|侧面|上方)看|不同角度观察', shape):
        return '立体视图'
    if re.search(r'展开图|纸盒|折(?:叠|成|起)|空间重构|[四六八]面体|相对面|相邻面|公共棱|平面展开|特殊的面', shape):
        return '空间重构'
    if re.search(r'方块组合|立体拼|立体组合|立体图形|立体几何|正方体|长方体|积木|小方块堆|立体块|空间拼', shape):
        return '立体组合与旋转'
    if re.search(r'拼[接合凑组图成出]|平行且等长|相消|拼在一起|平面组合|组合成|[小大]图形构成', shape):
        return '平面拼合'
    # 解析常先排除某个规律再给出方法，例如「无明显属性规律，考虑数量规律」。
    clue = re.sub(r'(?:无|没有|不具备|不考[虑查])(?:很|明显的?|统一的?|特殊的?){0,2}(?:属性|位置|数量|样式|对称性?)(?:规律)?|(?:属性|位置|数量|样式)(?:规律)?不明显', '', clue)
    if re.search(r'笔画|一笔|两笔|奇点|奇数点|笔连', clue):
        return '一笔画与多笔画'
    if re.search(r'样式规律|周遍|去同|存异|求同|求异|叠加|黑白运算|相加|相减|加减同异|去异', clue):
        return '图形样式规律'
    if '属性规律' in clue and '数量规律' not in clue and '位置规律' not in clue and '对称' in clue:
        return '图形属性规律'
    if re.search(r'位置规律|重心位置|平移|旋转|翻转|移动|顺时针|换位|逆时针', clue):
        return '图形位置规律'
    if re.search(r'数量规律|数量比|数数|数[点线角面素]|个[点角面]|[线边点角面素]的?[数条个]|封闭(?:空间|区域|面)的?[个数]|交点|直角|种类|部分数|元素数|依次[为是]?[0-9]', clue):
        return '图形数量规律'
    if re.search(r'属性规律|对称|曲直|曲线|直线|封闭|开[闭放]|直曲|开放性', clue):
        return '图形属性规律'
    if re.search(r'相交|重合|内外|相[离连接邻切]|图形间关系|包含|公共[边点]|连接|相切', clue):
        return '图形间关系'
    if re.search(r'分成两类|分为两类|分组分类|分成两组', shape):
        return '图形分组'
    return '图形综合规律'


def _logic(ask, stem, analysis, tag):
    lead = analysis[:85]
    if re.search(r'最[为相]?类似|推理.{0,8}(?:相同|相似|类似|相近)|结构.{0,8}(?:相似|相同|类似)|(?:方式|形式|逻辑错误).{0,7}(?:类似|相同|相似)', ask) or re.search(r'分析.{0,5}推理形式|结构比较|平行结构', lead):
        return '结构比较'
    if re.search(r'弱点|漏洞|缺陷|谬误|逻辑错误|评价|不严密|论证.{0,7}(?:问题|错误)|评估|论证方式', ask):
        return '论证评价'
    if re.search(r'削弱|质疑|推翻|反驳|驳斥|驳倒|最严重的障碍|反对|动摇|辩驳|反证|挑战|否定|不成立|提出疑问', ask) or '削弱' in tag:
        return '削弱论证'
    if re.search(r'前提|基于.{0,8}假设|(?:必要|隐含|需要|依赖|假定|依赖于|必须).{0,9}(?:假[设定]|补充)|(?:假设|假定)(?:是|了|如下|哪|下列)|须具备.{0,6}条件|需要.{0,7}条件', ask) or tag in ('大前提', '搭桥'):
        return '前提假设'
    if re.search(r'解释|化解.{0,6}矛盾|说明.{0,8}(?:现象|差异|原因)|[最更]可能.{0,5}原因', ask) or re.search(r'解释[型类]|解释原因|找出题干矛盾(?:现象|之处|点)', lead):
        return '解释矛盾'
    if re.search(r'加强|支持|增强|佐证|强化|证明|有力地?说明|论据|辩护|补充.{0,8}论证|论证.{0,8}成立', ask) or re.search(r'加强|补充论据', tag):
        return '加强论证'
    if re.search(r'真假推理|矛盾命题|矛盾关系|一真[一三]假|两真两假|真话|假话', lead) or re.search(r'猜对了.{0,9}猜错了|只有.{0,6}(?:人|个|句|位|项).{0,8}(?:假|真实|正确|错误|是对的|为真|说真|猜对|猜错|说谎)', stem):
        return '真假推理'
    if re.search(r'信息匹配|分析推理|排列组合|突破口|分析题干(?:的)?条件|整理(?:题干)?条件|分析条件|列表|匹配关系|确定性信息', lead):
        return '分析推理'
    if re.search(r'翻译|充分(?:必要)?条件|必要条件|形式推理|关联词推|逆否|前推后|后推前|否后|肯前|直言命题|三段论', lead):
        return '翻译推理'
    if '日常' in lead:
        return '日常结论'
    if re.search(r'论点|论据|论证|论断|论述逻辑', lead + ask):
        if re.search(r'削弱|反驳|质疑', analysis):
            return '削弱论证'
        if re.search(r'加强|支持论点|补充论据', analysis):
            return '加强论证'
        return '论证评价'
    if re.search(r'甲、?乙、?丙|[ABC][、，]?[BC][、，]?[CD]|[（(]1[）)].{1,150}[（(]2[）)]|[①②③]|[三四五六七八][名人位]|[三四五六]个(?:人|学生|小组)', stem):
        return '分析推理'
    if re.search(r'只有.{1,50}才|如果.{1,45}(?:那么|则|就)|只要.{1,40}就|除非|所有.{1,30}都', stem):
        return '翻译推理'
    return '日常结论'


def classify(q):
    tag = q['subtopic'] or ''
    stem = re.sub(r'\s+', '', q['stem'])
    analysis = re.sub(r'\s+', '', q['analysis'][:850])
    lead = analysis[:70]
    # 部分卷在问句后列出罗马编号的待选命题。
    question = re.split(r'[：:？?]Ⅰ[.、．]', stem)[0]
    ask = re.split(r'[。！？!?]', question.rstrip('。！？!?'))[-1][-62:]
    context = stem + q['material'][:500]
    if re.search(r'论点[：:]|论据[：:]', lead) and re.search(r'如果为真|最能(?:削弱|支持|质疑)', ask):
        return '逻辑判断', _logic(ask, context, analysis, tag)
    if re.search(r'根据.{0,7}定义|上述定义|典型例证|符合.{0,12}定义', stem[-100:]) or re.search(r'定义.{0,4}关键|单定义|多定义|定义判断|题干定义', lead) or '单定义-' in tag:
        return '定义判断', _definition(stem, ask, analysis)
    if re.search(r'确定逻辑关系最为明显|事件排序|事件的逻辑顺序|五个事件', lead) or (re.search(r'[（(]5[）)]', stem) and re.search(r'1[-、，]?|①', ''.join(q['options'])) and len(stem) < 120):
        return '逻辑判断', '事件排序'
    if re.search(r'一串符号|字符串|字符.{0,5}规律|分析符号间关系|符号推理|字母.{0,4}规律', lead) or re.fullmatch(r'[\dA-Za-z]+', stem) and len(stem) > 4:
        return '逻辑判断', '符号推理'
    if re.search(r'题干.{0,5}(?:词语|两词|三词)|词语.{0,5}逻辑关系|类比推理|语义关系-|逻辑关系-', lead + (tag if tag != '类比推理' else '')) or re.search(r'相当于.{0,12}对于|对于.{0,14}相当于', stem) or (len(stem) <= 36 and re.search(r'[：:]', stem) and not re.search(r'下列|以下|哪|根据|[图。]|[？?]', stem)):
        return '类比推理', _analogy(stem, analysis)
    if re.search(r'元素组成|图形组成|平面拼合|空间重构|分组分类|立体图形的视图|三视图|图形推理|原展开图|[数量位置属性样式]规律-', lead + (tag if tag != '图形推理' else '')) or re.search(r'图形.{0,24}(?:拼|规律|特征|问号|折成|组合)|展开图|正方体|截面图|[左主俯仰]视图|问号处|图形分成|方块组合|[图]中.{0,5}图形', stem):
        return '图形推理', _figure(stem, analysis, tag)
    if re.search(r'翻译题干|论点|论据|日常结论|找出矛盾|真假推理|分析推理|突破口|分析题干条件|推理形式|充分必要条件', lead) or re.search(r'削弱|支持|如果为真|解释上述|推出|推理|正确的结论|最能质疑|前提|一定可以得出', ask):
        return '逻辑判断', _logic(ask, context, analysis, tag)
    if tag == '图形推理':
        return '图形推理', _figure(stem, analysis, tag)
    if tag == '类比推理' and len(stem) < 42 and not re.search(r'以下|下列|[甲乙丙]|哪|[。？?]|如果|可以|可能', stem) and not q['material']:
        return '类比推理', _analogy(stem, analysis)
    if re.search(r'课程|老师|教师|学科|竞赛', stem) and re.search(r'甲|乙|丙|三位|四位|五位', stem):
        return '逻辑判断', '分析推理'
    if re.search(r'科学推理|科学量|化学|烧杯|摩擦力|电流|电压|电阻|滑轮|磁场|重力|浮力|惯性|加速度|光线|小球|折射|力臂|压强|杠杆|动能|重心|天平|电路|质量守恒|化学反应|生成物|化学式|溶液|气压|电荷|重物|物块|弹簧|定滑轮|植物细胞|显微镜|生物学|遗传物质|光合作用|化学方程式|物理学|化学实验', stem + lead):
        return '科学推理', '科学原理与实验'
    if tag == '定义判断':
        return '定义判断', _definition(stem, ask, analysis)
    return '逻辑判断', _logic(ask, context, analysis, tag)
