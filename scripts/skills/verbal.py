"""言语题按设问及作答方式分类，不用正文中恰好出现的话题词判题型。"""
import re


def _fill(options, tags, lead):
    # 相同的四字总长可能是一个成语，也可能是两个实词。先按每个选项内部的空格分词。
    if re.search(r'混搭|成语[和与、]实词|实词[和与、]成语', tags + lead[:23]):
        return '混搭填空'
    chunks = [re.findall(r'[一-龥]+', option) for option in options]
    if '虚词' in tags + lead[:24] or '关联词填空' in lead[:25]:
        return '虚词与关联词'
    links = r'^(?:不但|不仅|不止|尽管|即使|但是|可是|只要|只有|才|而且|而|虽然|甚至|仍然|却|就|所以|因为|如果|无论|不论|既|也|和|与|又|则|因而|因此|但|还是|然而|或|或者|并|都|且|就能|才能|哪怕|不管|即便|以至于|以致|以至|从而|既然|那么|不如|与其|宁可)$'
    words = [w for option in chunks for w in option]
    if not words and '成语' in lead:
        return '成语填空'
    if words and sum(bool(re.match(links, w)) for w in words) >= len(words) * .6:
        return '虚词与关联词'
    if '成语填空' in tags:
        return '成语填空'
    if '实词填空' in tags:
        return '实词填空'
    votes = [any(len(w) == 4 for w in opt) for opt in chunks]
    if votes and sum(votes) > len(votes) / 2:
        mixed = sum(any(len(w) != 4 for w in opt) for opt in chunks)
        if mixed > len(votes) / 2:
            return '混搭填空'
        if not re.search(r'第[二三四]空|第二个空', lead):
            return '成语填空'
        if any(len(opt) > 1 for opt in chunks):
            return '成语填空'
    return '实词填空'


def classify(q):
    tag = q['subtopic'] or ''
    stem = re.sub(r'\s+', '', q['stem'])
    options = q['options']
    lead = re.sub(r'\s+', '', q['analysis'][:180])
    # 截去背景叙述；问句有时位于句首，排序、填空题会另行检查选项。
    ask = re.split(r'[。！？!?]', stem.rstrip('。！？!?'))[-1][-64:]
    # 旧卷偶有成组的跨模块标签，保留明确的阅读、字词设问，避免把解析中的论点等当作题型。
    if not re.search(r'(?<!名句的)作者|概括|文意|文中|上文|文字|文段|段话|语式|主旨|词语|标题|段落|画线|划线|修辞', ask) and not re.search(r'中心理解|第[一二三]空|语句|词句理解', lead[:24]):
        if re.search(r'(?:本题|此题).{0,6}考查(?:法律|政治|科技|地理|人文|历史|经济|物理|毛中特|民法|管理学)|【《中华人民共和国民法典》', lead[:38]):
            return '综合辨析', '常识辨析'
        if not q['material'] and (re.search(r'题干词语', lead[:28]) or re.search(r'相当于.{0,20}对[于於]|[：:].{0,6}相当于.{1,12}[：:]', stem)):
            return '综合辨析', '词项类比'
        if re.search(r'翻译题干|论点[与和]?论据|找出题干矛盾|分析题干(?:条件|已知信息|推理形式)|第一步：找关系|日常结论题', lead[:38]) or re.search(r'(?:最能|不能)(?:削弱|质疑|支持)上述|年龄.{0,5}排序', ask):
            return '综合辨析', '逻辑推断'
        if re.search(r'数列|观察数阵', lead[:24]) or (
            not q['material'] and options and all(re.fullmatch(r'[\d.％%一二三四五六七八九十]+|\d+月\d+日', o.strip()) for o in options)
            and not re.search(r'文中|文段|文章|语句|横线|排序', stem)
        ) or (re.search(r'增长了|比.{0,9}低|扩大了', ask) and all(o == '[图]' for o in options)):
            return '综合辨析', '数量推算'
        if re.search(r'元素组成|[平立]体?面?拼合|三视图|展开图|空间重构', lead[:34]) or ('[图]' in stem and re.search(r'图形|折叠|俯视图|立方体|问号处', stem)):
            return '综合辨析', '图形辨析'

    # 组合选择（①②④ / ①③④）与排序的区别在于各选项的编号集合是否相同。
    orders = [sorted(re.findall('[①-⑩]', o)) for o in options]
    if (orders and len(orders[0]) >= 3 and not re.search(r'第一空|语句填空', lead[:18]) and all(x == orders[0] for x in orders)) or re.search(
        r'语序|重新排列|排列组合最连贯|排序|顺序排列|排列顺序', ask
    ) or re.search(r'语句排序|判断首句|确定首句|对比首句|首句均为', lead[:40]):
        return '语句表达', '语句排序'
    if re.search(r'语病|病句|成分残缺|搭配不当', ask) or re.search(r'语病|病句|成分残缺', lead[:20]):
        return '语句表达', '病句辨析'
    if re.search(r'歧义|语义不明|表意不明', ask + lead[:22]):
        return '语句表达', '歧义辨析'
    if re.search(r'错别字|字形|读音|注音|字音|标点符号|修辞手法|修辞方法|(?:成语|词语).{0,7}(?:使用|运用)|(?:用语|用词|词语使用|表达)得体', ask):
        return '语句表达', '字词与修辞'
    if re.search(r'标题|题目最|拟题|题名', ask) or '标题填入题' in tag + lead[:22]:
        return '片段阅读', '标题选择'
    if re.search(r'接下来|接下去|接着.{0,6}(?:讲|谈|论|说|写)|下文.{0,10}(?:可能|应该|讲|讨)|上文最可能|最可能承接|续写', ask) or '接语选择' in lead[:55]:
        return '片段阅读', '接语选择'
    if any(re.search(r'填入.{0,14}(?:哪一处|何处|哪一段|哪两个|位置)|(?:插入|置于|放在|放入|添加到|加在|安放在).{0,15}(?:文中|第.{1,4}段|哪个位置|哪|何处)|最适合.{0,6}位置', part) for part in (ask, stem[:38])) or '语句插入' in lead[:30]:
        return '语句表达', '语句衔接'
    lengths = [len(re.sub(r'\s+', '', o)) for o in options]
    short = bool(lengths) and max(lengths) <= 6
    fill = re.search(r'填入|填在|填到|填补|补入|填充|空缺处|空白处|填空|补充到|补充在', ask + stem[:18])
    word = re.search(r'实词填空|成语填空|混搭填空|第[一二三四五六]个?空|近义实词|实词辨析', tag + lead[:38])
    sentence = re.search(r'语句填空|横线(?:出现|位于|在)(?:在)?(?:文段|文章|开头|结尾|中间|文末)|(?:填入|填在).{0,20}(?:一句|语句|句子|一段话|连贯)', tag + lead[:42] + ask)
    if sentence or ('第一空' in lead[:15] and re.search('[①-⑩]', stem) and re.search(r'句|语段', stem[:24])) or (fill and not word and not short and tag != '逻辑填空' and '词语' not in ask):
        return '语句表达', '语句填空'
    if word or (fill and (short or '词语' in ask)) or (
        tag == '逻辑填空' and not re.search(r'细节判断|中心理解|文段开篇|语句排序|词句理解|定位材料', lead[:40])
    ):
        return '逻辑填空', _fill(options, tag, lead)

    if q['material'] and re.search('对应正确|对应错误', ask):
        return '片段阅读', '细节判断'
    if re.search(r'结构|论证方法|行文脉络|行文顺序|论证方式|论述顺序|写作手法|写作顺序|叙述顺序|论述层次|表达方式', ask) and re.search('文段|本文|文章|文字|行文|写作|作者|段落', ask):
        return '片段阅读', '篇章结构'
    if re.search(r'指代|指的是|所指|指什么|意指|含义|涵义|内涵|(?<!主要)意思是|意为|是指|“[^”]{1,22}”.{0,6}理解|理解.{0,5}“|[画划]线.{0,10}(?:句|词|意|理)|这句话.{0,6}(?:表达|理解|意)', ask) or re.search(r'词句理解|词语理解|代词指代|语句理解', lead[:39]):
        return '片段阅读', '词句理解'
    if re.search(r'(?:作者|文段|文中).{0,20}(?:态度|立场|情感|语气|看法)|作者.{0,7}(?:赞同|认同|支持|反对|倾向)|(?:符合|不符|体现|属于)作者.{0,4}观点|作者的观点', ask) or '态度理解' in lead[:45]:
        return '片段阅读', '观点态度'
    if re.search(r'意在|旨在|意图|用意|意欲|目的(?:是|在)|想要?(?:说明|表达|强调|提醒|告诉|传达|表明)|要告诉|启示|寓意|意欲', ask):
        return '片段阅读', '意图判断'
    if re.search(r'主旨|主[要题].{0,7}(?:说明|讲|介绍|表达|内容|观点|意思|强调|阐|论述|谈|说|关于|告诉|支持|讲述|表明|描写|分析|批评|探讨|讨论|是)|概括|主题|中心思想|中心论点|核心观点|重在|强调的是|关键词|概述|重点|段意|大意|核心内容', ask):
        return '片段阅读', '主旨概括'
    if re.search(r'推[出知断导论]|得出|可[以得]?知|由此可见|由此看来|可以判断|可以看出', ask):
        return '片段阅读', '文意推断'
    if re.search(r'细节判断', tag + lead[:50]) or re.search(r'提及|涉及|不符|一致|(?:说法|表述|叙述|描述|理解).{0,14}(?:正确|错误|准确|不当|有误|恰当)|不包括|符合文意|与原文', ask):
        return '片段阅读', '细节判断'
    if re.search(r'中心理解|中心主旨|文段开篇|文段首先|文段首句', lead[:45]) or re.search(r'这段(?:话|文字)|这表明|作者认为|表达的观点|主要', ask):
        return '片段阅读', '主旨概括'
    if tag == '语句表达' and not q['material']:
        if re.search(r'横线|语句填空|衔接|填入|空白处', lead):
            return '语句表达', '语句填空'
        return '语句表达', '字词与修辞'
    return '片段阅读', '细节判断'
