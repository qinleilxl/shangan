"""行测资料分析。优先用解析对本题的直接定性，再看问法，避免拿材料中的数字猜题型。"""
import re


def classify(q):
    stem = re.sub(r'\s+', '', q['stem'])
    analysis = re.sub(r'\s+', '', q['analysis'])
    old = q['subtopic']
    comparison = bool(re.search(r'排序|[由从][高大低小][到至]|最高|最大|最低|最小|最多|最少|高于|低于|超过|几个|哪[一项个]|最快|最慢|大小关系', stem))
    combined = ('综合', '综合判断')
    if re.search(r'(推出|推断|推知|得出|得知|说法|表述|描述|结论|判断|叙述|推测|推论|符合.*资料|符合.*材料|与.*相符|正确的有|不正确的有)', stem) and not re.search(
            '排序|排列|变化趋势图|饼图|折线图|示意图|条形图|柱状图', stem):
        return combined
    if re.search('饼图|扇形图|柱状图|折线图|条形图|示意图|哪幅图|图示|下图|下列图|变化趋势|图形.*反映', stem):
        return '综合', '图表与趋势'
    if re.search('正确|错误|符合|相符|为真', stem) and not comparison and re.search(r'A[项、.].*?B[项、.]', analysis):
        return combined

    def explicit(label):
        if '综合分析' in label:
            return combined
        if '平均' in label or '均值' in label:
            if re.search('增长率|增长量|两期|增速', label):
                return '平均数', '两期平均数'
            return '平均数', '基期平均数' if '基期' in label else '现期平均数'
        if '比重' in label:
            if re.search('两期|升降|变化|增长', label):
                return '比重', '两期比重'
            if '混合' in label:
                return '比重', '混合比重'
            return '比重', '基期比重' if '基期' in label else '现期比重'
        if re.search('倍数|比值|倍比', label):
            if '基期' in label:
                return '倍数', '基期倍数'
            return '倍数', '比值计算与比较' if '比值' in label else '现期倍数'
        if re.search('增长量|增量|增长额|减少量', label):
            if '年均' in label:
                return '增长', '年均增长量'
            return '增长', '增长量比较' if '比较' in label or comparison else '增长量计算'
        if re.search('增长率|增速|增幅|变化率', label):
            for prefix in ('混合', '年均', '间隔'):
                if prefix in label:
                    return '增长', prefix + '增长率'
            return '增长', '增长率比较' if '比较' in label or comparison else '增长率计算'
        if '基期' in label:
            return '基期与现期', '基期比较' if '比较' in label else '基期计算'
        if '现期' in label:
            return '基期与现期', '现期计算'
        if re.search('找数|读数|排序类|简单比较', label):
            return '综合', '读数与排序'
        if re.search('加减|四则|简单计算', label):
            return '综合', '加减与合计'

    # Some papers have a detailed label followed by the format of the material.
    if old not in ('综合', '增长', '倍数', '比重', '平均数', ''):
        result = explicit(old)
        if result:
            return result
    for m in re.finditer(r'(?:本题(?:为|是|属于|主要考查|考查)|考查(?:的是)?|判[定断](?:本题)?为)([^，。；]{2,20}?)(?:问题|，|。|类题)', analysis[:180]):
        result = explicit(m[1])
        if result:
            return result
    if re.search('年均|平均每年', stem) and re.search('增加|减少|增长|下降|增[幅量速]|上升', stem):
        return '增长', '年均增长率' if re.search('率|增速|增长速度|增幅|%', stem + ''.join(q['options'])) else '年均增长量'
    if re.search('几倍|多少倍|的倍数|倍左右|倍以上|倍以下|倍的|为.*倍|倍[？：?]$', stem) or old == '倍数':
        return '倍数', '基期倍数' if '基期' in analysis[:200] else '现期倍数'
    if re.search('占.{0,35}(?:比|重|份额|百分之|多少|[：？])|比重|占比|所占|比例|份额', stem) or old == '比重':
        if re.search('百分点|上[升涨]|下降|提高|降低|增加|减少|变化|相比|高于|低于', stem) and re.search('上年|同比|上月|上期|比.{1,8}年|百分点|环比', stem):
            return '比重', '两期比重'
        return '比重', '基期比重' if '基期' in analysis[:160] else '现期比重'
    if re.search('平均|人均|每[万百一名户个家公亩平辆人]|均价|单位面积', stem) or old == '平均数':
        if re.search('同比|环比|增长|下降|上年|上月|增加|减少', stem):
            return '平均数', '两期平均数'
        return '平均数', '基期平均数' if '基期' in analysis[:160] else '现期平均数'
    if '百分点' in stem:
        return '增长', '百分点变化'
    if re.search('增长量|增量|增长额|减少量|净增|增收|增加最多|下降最多|增长最多|[多少](?:出|了)?多少|[多少]了?约|约[多少](?!少)', stem) or re.search('增长量|增量', analysis[:130]):
        return '增长', '增长量比较' if comparison else '增长量计算'
    if re.search('增速|增长率|降幅|增幅|变化率|涨幅|下降率|增长速度|同比|环比|翻番|增加|减少|增长|下降', stem) or old == '增长':
        if not re.search(r'率|增速|增长速度|[涨增降]幅|%|％|百分之|成[左右]', stem + ''.join(q['options'])) and re.search('增加|减少|增长|下降|提高|多了|少了', stem):
            return '增长', '增长量比较' if comparison else '增长量计算'
        if '混合增长率' in analysis[:170]:
            return '增长', '混合增长率'
        if '间隔增长率' in analysis[:170]:
            return '增长', '间隔增长率'
        return '增长', '增长率比较' if comparison else '增长率计算'
    if '基期' in analysis[:140]:
        return '基期与现期', '基期比较' if comparison else '基期计算'
    if re.search('之比|比值|比为|比约', stem):
        return '倍数', '比值计算与比较'
    if re.search('合计|之和|相差|差值|一共|总共|总和|差额|共计|累计|加总|共接待|共有|总计', stem):
        return '综合', '加减与合计'
    if comparison or re.search('数量关系|排名|依次|第几|哪个|多少个|多少年|多少月|几个|几次|第[一二三]位', stem):
        return '综合', '读数与排序'
    if re.search('以下|下列|正确|不符|错误', stem) and len(stem) < 32:
        return combined
    return '基期与现期', '现期计算'
