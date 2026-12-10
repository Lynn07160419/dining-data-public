#!/usr/bin/env python3
"""Curated dining directions. Attributes describe the representative experience,
not every dish a restaurant may serve. Omitted dimensions are intentionally unknown.
"""
import json
from pathlib import Path

# Format: name | short, user-facing description. These are dining directions,
# not individual merchant menu entries. Order gives a stable default ranking.
groups = {
 "地方菜与菜馆": """川菜|麻辣鲜香的四川风味
湘菜|鲜辣下饭的湖南风味
东北菜|炖菜、炒菜和实在的东北风味
粤菜|清鲜与烧腊兼有的广东风味
潮汕菜|讲究鲜味的潮汕风味
杭帮菜|江南风味的杭州菜馆
上海本帮菜|浓油赤酱的上海风味
淮扬菜|细致鲜和的淮扬风味
鲁菜|以咸鲜、葱香见长的山东风味
北京菜|京味菜肴和传统风味
西北菜|面食与烤肉常见的西北风味
新疆菜|烤肉、面食与新疆风味
云南菜|菌菇、酸鲜等云南风味
贵州菜|酸辣开胃的贵州风味
湖北菜|蒸菜、汤菜等湖北风味
江西菜|鲜辣下饭的江西风味
福建菜|鲜香汤菜等福建风味
客家菜|客家风味的蒸菜与焖菜
徽菜|徽州风味的烧菜与炖菜
台湾菜|台湾风味的菜肴和饭食
家常菜|熟悉的炒菜、炖菜与下饭菜
茶餐厅|港式饭面、小吃和饮品""",
 "火锅与涮煮": """川渝火锅|红汤锅底，边涮边吃
铜锅涮肉|铜锅清汤涮肉，蘸料按喜好调
潮汕牛肉火锅|清汤现涮牛肉，突出肉的鲜味
椰子鸡|椰子水煮鸡，汤底清甜
云南菌汤锅|以菌菇鲜味为主的热锅
贵州酸汤火锅|酸香锅底，涮肉菜与蔬菜
羊蝎子火锅|以羊蝎子为主角的热锅
鱼火锅|以鱼为主角的热锅
猪肚鸡|猪肚与鸡同煮的热汤锅
海鲜火锅|以鱼虾贝类等海鲜为主的热锅
串串香|把荤素食材串起来涮着吃
火锅鸡|以鸡肉为主角的热锅
蛙火锅|以蛙肉为主角的热锅
港式打边炉|港式风味的涮煮热锅
寿喜锅|日式甜咸锅底，涮煮肉菜""",
 "烧烤烤肉": """烤串|炭烤或炉烤的荤素串串
中式烤肉|中式调味，烤着吃的肉与菜
韩式烤肉|烤肉配生菜、蘸料和小菜
日式烧肉|日式风味的烤肉与蘸料
铁板烧|肉菜在铁板上现煎现烤
烤鱼|烤鱼搭配配菜与调味锅汁
烤鸭|以烤鸭为主角的北京风味""",
 "特色专门店": """酸菜鱼|酸香汤底搭配鱼片
麻辣香锅|荤素食材干拌炒出麻辣香气
干锅|锅中炒香的荤素食材
鸡公煲|酱香鸡肉煲，也可搭配涮菜
黄焖鸡|焖鸡配米饭的快餐方向
焖锅|荤素食材与酱汁同锅焖煮
肉蟹煲|蟹与其他食材同煲
东北铁锅炖|大锅炖肉菜，配贴饼子等主食
砂锅菜|砂锅端上桌的热乎菜肴""",
 "米饭快餐": """盖浇饭|米饭上搭配一份浇头
炒饭|米饭与配料一起炒香
煲仔饭|砂锅焖出的米饭与浇头
烧腊饭|烧腊搭配米饭
卤肉饭|卤肉浇在米饭上
猪脚饭|猪脚搭配米饭
咖喱饭|咖喱浇汁搭配米饭
石锅拌饭|米饭、配菜放在石锅里拌着吃
日式丼饭|日式浇头搭配一碗米饭""",
 "面馆": """兰州牛肉面|清汤牛肉面，可按喜好加辣
重庆小面|重庆风味的麻辣面
刀削面|刀削成片的面条，可选汤面或拌面
油泼面|热油激出香气的拌面
热干面|芝麻酱香的武汉拌面
炸酱面|面条配炸酱与菜码
河南烩面|汤面搭配宽面片与配菜
臊子面|西北风味的酸辣汤面
焖面|面条与菜一起焖熟
炒面|面条与配菜一起炒香
凉面|凉着吃的拌面
日式拉面|日式汤底搭配面条与配菜""",
 "粉类与麻辣小吃": """桂林米粉|桂林风味米粉，配卤水与配料
螺蛳粉|酸辣鲜香的广西米粉
过桥米线|热汤米线，搭配肉菜等配料
酸辣粉|酸辣口味的粉条
牛肉粉|牛肉搭配米粉的粉面方向
羊肉粉|羊肉搭配米粉的粉面方向
花甲粉|花甲和粉丝的鲜香组合
凉皮|凉拌面皮，配调味汁和配菜
麻辣烫|自选食材，在锅中烫熟
冒菜|荤素食材烫熟后配麻辣调味""",
 "面点与早餐": """饺子|带馅的面点，蘸着吃
馄饨|热汤馄饨，或拌上红油吃
生煎|底部煎香的带馅面点
包子|热乎的带馅面点
粥铺|一碗粥，搭配面点或小菜
广式早茶|点心与茶一起慢慢吃
肠粉|软滑米浆皮包裹馅料
肉夹馍|馍里夹上肉馅
煎饼果子|现摊煎饼搭配鸡蛋和薄脆等
馅饼|带馅的煎饼或烙饼""",
 "西式与其他异域料理": """汉堡炸鸡|汉堡、炸鸡等西式快餐
披萨|烤饼上搭配芝士和各式配料
意面|意大利面搭配酱汁
牛排|煎烤牛排搭配配菜
轻食沙拉|蔬菜搭配肉、蛋或谷物
三明治|面包夹着肉、蛋或蔬菜
寿司|寿司饭搭配鱼、蛋或蔬菜
日式定食|一份主菜搭配米饭和小菜
韩式炸鸡|韩式风味的酥脆炸鸡
韩式部队锅|韩式风味的分享热锅
泰国菜|泰式风味的菜肴和饭面
越南菜|越南风味的菜肴和粉面""",
 "海鲜与熟食小吃": """海鲜排档|鱼虾贝类等海鲜现点现做
小龙虾|小龙虾搭配喜欢的口味
大闸蟹|以大闸蟹为主角的时令风味
卤味熟食|卤制荤素熟食，适合按份选
炸串|荤素食材串起来炸着吃""",
 "甜点与饮品": """面包烘焙|面包、可颂等烘焙点心
蛋糕|蛋糕与甜味烘焙点心
糖水甜品|糖水、豆花等甜品
冰淇淋|冰凉的冰淇淋或雪糕
冰粉凉糕|冰粉、凉糕等清凉甜食
奶茶|奶茶或奶盖茶饮
果茶|水果风味的茶饮
咖啡|咖啡饮品
酸奶水果碗|酸奶搭配水果与谷物""",
}

rows=[]
for group, block in groups.items():
 for line in block.splitlines():
  name, description=line.split('|',1)
  rows.append({'id':'category:'+name,'name':name,'group':group,'description':description,'attributes':{}})
assert len(rows)==120 and len({r['name'] for r in rows})==120
by_name={r['name']:r for r in rows}
def names(s): return s.split('、') if s else []
def assign(dimension,value,items):
 for name in names(items):
  if name not in by_name: raise ValueError((dimension,name))
  by_name[name]['attributes'].setdefault(dimension,[]).append(value)
def group_names(group): return '、'.join(r['name'] for r in rows if r['group']==group)

# Broad intentions and restaurant formats are intentionally overlapping only
# where a category commonly serves both roles (for example 包子 and 小龙虾).
for r in rows:
 a=r['attributes']; name=r['name']; group=r['group']
 a['purpose']=['meal'] if group not in ('甜点与饮品',) else []
 if name in names('卤味熟食、炸串'): a['purpose']=['snack']
 if name in names('小龙虾、大闸蟹、烤串、麻辣烫、冒菜、馄饨、生煎、包子、肠粉、肉夹馍、煎饼果子、馅饼、三明治'): a['purpose'].append('snack')
 if group=='甜点与饮品':
  a['purpose']=['drink'] if name in names('奶茶、果茶、咖啡') else ['sweet']
 if name=='面包烘焙': a['purpose']=['snack','sweet']
 if group=='地方菜与菜馆': a.update(direction=['restaurant'],restaurant=['local'])
 elif group=='火锅与涮煮': a.update(direction=['hot_grill'],hot_grill=['hotpot'])
 elif group=='烧烤烤肉': a.update(direction=['hot_grill'],hot_grill=['grill'])
 elif group=='特色专门店': a.update(direction=['restaurant'],restaurant=['specialty'])
 elif group=='米饭快餐': a.update(direction=['quick'],quick=['rice'])
 elif group=='面馆' or group=='粉类与麻辣小吃': a.update(direction=['quick'],quick=['noodle'])
 elif group=='面点与早餐': a.update(direction=['quick'],quick=['buns'])
 elif group=='西式与其他异域料理': a.update(direction=['restaurant'],restaurant=['foreign'])
 elif group=='海鲜与熟食小吃': a.update(direction=['restaurant'],restaurant=['seafood'])
 else: a.update(direction=['treat'],treat=['drink' if name in names('奶茶、果茶、咖啡') else 'bakery' if name in names('面包烘焙、蛋糕') else 'dessert'])
 if name in names('麻辣烫、冒菜'): a.pop('quick',None);a.update(direction=['hot_grill'],hot_grill=['individual'])
 if name in names('汉堡炸鸡、披萨、三明治'): a.pop('restaurant',None);a.update(direction=['quick'],quick=['western'])
 if name=='韩式部队锅': a.pop('restaurant',None);a.update(direction=['hot_grill'],hot_grill=['hotpot'])
 if name in names('卤味熟食、炸串'): a.pop('restaurant',None);a.update(direction=['treat'],treat=['snack'])
 if name=='烤鸭': a.pop('hot_grill',None);a.update(direction=['restaurant'],restaurant=['specialty'])

# Regional prompts only become eligible when every remaining category has a
# stable regional answer. Broad or mixed restaurant concepts omit the field.
assign('region','southwest','川菜、湘菜、云南菜、贵州菜、江西菜、湖北菜')
assign('region','north','东北菜、鲁菜、北京菜、西北菜、新疆菜')
assign('region','southeast','杭帮菜、上海本帮菜、淮扬菜、徽菜、粤菜、潮汕菜、福建菜、客家菜、台湾菜')
assign('region','everyday','家常菜、茶餐厅')

# Concrete follow-up choices describe how people choose within a format.
assign('pot_core','mixed','川渝火锅、贵州酸汤火锅、串串香、港式打边炉、寿喜锅、韩式部队锅')
assign('pot_core','beef_lamb','铜锅涮肉、潮汕牛肉火锅、羊蝎子火锅')
assign('pot_core','chicken_mushroom','椰子鸡、云南菌汤锅、猪肚鸡、火锅鸡')
assign('pot_core','seafood_frog','鱼火锅、海鲜火锅、蛙火锅')
assign('noodle_base','wheat','兰州牛肉面、重庆小面、刀削面、油泼面、热干面、炸酱面、河南烩面、臊子面、焖面、炒面、凉面、日式拉面')
assign('noodle_base','rice','桂林米粉、螺蛳粉、过桥米线、牛肉粉、羊肉粉')
assign('noodle_base','other','酸辣粉、花甲粉、凉皮')
assign('noodle_region','northwest','兰州牛肉面、刀削面、油泼面、臊子面')
assign('noodle_region','north','炸酱面、河南烩面、焖面')
assign('noodle_region','south','重庆小面、热干面')
assign('noodle_region','other','炒面、凉面、日式拉面')
assign('rice_kind','topping','盖浇饭、烧腊饭、卤肉饭、猪脚饭')
assign('rice_kind','fried','炒饭')
assign('rice_kind','claypot','煲仔饭')
assign('rice_kind','foreign','咖喱饭、石锅拌饭、日式丼饭')

# Values below describe common representative forms, not a rule about every
# item on the menu. Unknown or regularly variable attributes remain absent.
assign('temperature','hot','川菜、湘菜、东北菜、粤菜、潮汕菜、杭帮菜、上海本帮菜、淮扬菜、鲁菜、北京菜、西北菜、新疆菜、云南菜、贵州菜、湖北菜、江西菜、福建菜、客家菜、徽菜、台湾菜、家常菜、川渝火锅、铜锅涮肉、潮汕牛肉火锅、椰子鸡、云南菌汤锅、贵州酸汤火锅、羊蝎子火锅、鱼火锅、猪肚鸡、海鲜火锅、串串香、火锅鸡、蛙火锅、港式打边炉、寿喜锅、烤串、中式烤肉、韩式烤肉、日式烧肉、铁板烧、烤鱼、烤鸭、酸菜鱼、麻辣香锅、干锅、鸡公煲、黄焖鸡、焖锅、肉蟹煲、东北铁锅炖、砂锅菜、盖浇饭、炒饭、煲仔饭、烧腊饭、卤肉饭、猪脚饭、咖喱饭、石锅拌饭、日式丼饭、兰州牛肉面、重庆小面、刀削面、油泼面、热干面、炸酱面、河南烩面、臊子面、焖面、炒面、日式拉面、桂林米粉、螺蛳粉、过桥米线、酸辣粉、牛肉粉、羊肉粉、花甲粉、麻辣烫、冒菜、饺子、馄饨、生煎、包子、粥铺、广式早茶、肠粉、肉夹馍、煎饼果子、馅饼、汉堡炸鸡、披萨、意面、牛排、日式定食、韩式炸鸡、韩式部队锅、泰国菜、越南菜、海鲜排档、小龙虾、大闸蟹、炸串')
assign('temperature','cold','凉面、凉皮、轻食沙拉、寿司、冰淇淋、冰粉凉糕、酸奶水果碗')
assign('taste','savory','川菜、湘菜、东北菜、粤菜、潮汕菜、杭帮菜、上海本帮菜、淮扬菜、鲁菜、北京菜、西北菜、新疆菜、云南菜、贵州菜、湖北菜、江西菜、福建菜、客家菜、徽菜、台湾菜、家常菜、川渝火锅、铜锅涮肉、潮汕牛肉火锅、椰子鸡、云南菌汤锅、贵州酸汤火锅、羊蝎子火锅、鱼火锅、猪肚鸡、海鲜火锅、串串香、火锅鸡、蛙火锅、港式打边炉、寿喜锅、烤串、中式烤肉、韩式烤肉、日式烧肉、铁板烧、烤鱼、烤鸭、酸菜鱼、麻辣香锅、干锅、鸡公煲、黄焖鸡、焖锅、肉蟹煲、东北铁锅炖、砂锅菜、盖浇饭、炒饭、煲仔饭、烧腊饭、卤肉饭、猪脚饭、咖喱饭、石锅拌饭、日式丼饭、兰州牛肉面、重庆小面、刀削面、油泼面、热干面、炸酱面、河南烩面、臊子面、焖面、炒面、凉面、日式拉面、桂林米粉、螺蛳粉、过桥米线、酸辣粉、牛肉粉、羊肉粉、花甲粉、凉皮、麻辣烫、冒菜、馄饨、生煎、包子、肠粉、肉夹馍、煎饼果子、馅饼、汉堡炸鸡、披萨、意面、牛排、轻食沙拉、三明治、寿司、日式定食、韩式炸鸡、韩式部队锅、泰国菜、越南菜、海鲜排档、小龙虾、大闸蟹、卤味熟食、炸串')
assign('taste','sweet','蛋糕、糖水甜品、冰淇淋、冰粉凉糕、奶茶、果茶、酸奶水果碗')
assign('flavor_style','rich','川菜、湘菜、上海本帮菜、新疆菜、贵州菜、江西菜、川渝火锅、贵州酸汤火锅、串串香、寿喜锅、烤串、中式烤肉、韩式烤肉、烤鱼、麻辣香锅、干锅、鸡公煲、黄焖鸡、螺蛳粉、酸辣粉、重庆小面、麻辣烫、冒菜、汉堡炸鸡、韩式炸鸡、韩式部队锅、炸串')
assign('flavor_style','light','潮汕牛肉火锅、椰子鸡、云南菌汤锅、猪肚鸡、港式打边炉、轻食沙拉')
assign('broth','with','川渝火锅、铜锅涮肉、潮汕牛肉火锅、椰子鸡、云南菌汤锅、贵州酸汤火锅、羊蝎子火锅、鱼火锅、猪肚鸡、海鲜火锅、串串香、蛙火锅、港式打边炉、寿喜锅、酸菜鱼、兰州牛肉面、河南烩面、日式拉面、螺蛳粉、过桥米线、酸辣粉、花甲粉、麻辣烫、馄饨、韩式部队锅')
assign('broth','without','烤串、中式烤肉、韩式烤肉、日式烧肉、铁板烧、烤鸭、麻辣香锅、干锅、盖浇饭、炒饭、煲仔饭、烧腊饭、卤肉饭、猪脚饭、咖喱饭、石锅拌饭、日式丼饭、油泼面、热干面、炸酱面、焖面、炒面、凉面、凉皮、饺子、生煎、包子、肠粉、肉夹馍、煎饼果子、馅饼、汉堡炸鸡、披萨、牛排、轻食沙拉、三明治、寿司、韩式炸鸡、大闸蟹、卤味熟食、炸串')
assign('spice','spicy','川菜、湘菜、贵州菜、江西菜、川渝火锅、贵州酸汤火锅、串串香、韩式部队锅、麻辣香锅、重庆小面、螺蛳粉、酸辣粉、麻辣烫、冒菜')
assign('spice','mild','椰子鸡、潮汕牛肉火锅、云南菌汤锅、猪肚鸡、港式打边炉、寿喜锅、热干面、炸酱面、包子、馄饨、寿司')

# 家常菜 commonly includes both clear and richly seasoned dishes. Keep it
# eligible for either flavor preference rather than treating variation as a veto.
assign('flavor_style','light','家常菜')
assign('flavor_style','rich','家常菜')

# Common serving styles are separate coherent temperature/taste profiles.
# A category remains a single recommendation; we never combine the hot taste
# of one style with the cold taste of a different style just to make a match.
# Sources on cold/hot dessert styles: Guangzhou Liwan government description of
# traditional desserts (https://www.lw.gov.cn/zjlw/lwdt/szlw/content/post_9042998.html)
# and Guangzhou government coverage (https://www.gzwxb.gov.cn/context/contextId/201053).
serving_profiles={
 '茶餐厅': [('hot','savory'),('hot','sweet'),('cold','sweet'),('ambient','savory'),('ambient','sweet')],
 '饺子': [('hot','savory')],
 '粥铺': [('hot','savory'),('hot','sweet'),('hot','other')],
 '广式早茶': [('hot','savory'),('hot','sweet')],
 '三明治': [('hot','savory'),('cold','savory'),('ambient','savory')],
 '卤味熟食': [('hot','savory'),('cold','savory'),('ambient','savory')],
 '包子': [('hot','savory'),('hot','sweet')],
 '面包烘焙': [('hot','savory'),('hot','sweet'),('hot','other'),('ambient','savory'),('ambient','sweet'),('ambient','other')],
 '蛋糕': [('cold','sweet'),('ambient','sweet')],
 '糖水甜品': [('hot','sweet'),('cold','sweet')],
 '奶茶': [('hot','sweet'),('cold','sweet')],
 '果茶': [('hot','sweet'),('cold','sweet')],
 '咖啡': [('hot','other'),('cold','other'),('hot','sweet'),('cold','sweet')],
}
for name,styles in serving_profiles.items():
 row=by_name[name]
 row['profiles']=[{'temperature':[temperature], 'taste':[taste]} for temperature,taste in styles]
 for key,index in [('temperature',0),('taste',1)]:
  row['attributes'][key]=list(dict.fromkeys(style[index] for style in styles))

# Keep evidence-backed corrections separate from the original classifications.
# A missing field stays unknown; variants override attributes as one coherent
# serving style, rather than combining traits from two different dishes.
valid={
 'temperature':{'hot','cold','ambient'}, 'taste':{'savory','sweet','other'},
 'flavor_style':{'light','rich'}, 'broth':{'with','without'}, 'spice':{'spicy','mild'},
}
unresolved={}
for review_file in ('outside-category-label-reviews.json','outside-category-label-reviews-round2.json','outside-category-label-reviews-round3.json'):
 review_path=Path(__file__).with_name(review_file)
 review=json.loads(review_path.read_text(encoding='utf-8'))
 seen=set()
 for decision in review['decisions']:
  name=decision['name']
  if name not in by_name or name in seen: raise ValueError(('reviewed category',name))
  seen.add(name)
  if not decision.get('reason'): raise ValueError(('missing reasoning',name))
  if any(source not in review['sources'] for source in decision.get('sources',[])):
   raise ValueError(('unknown source',name))
  row=by_name[name]
  pending=unresolved.setdefault(name,{})
  for key in [*decision.get('remove',[]),*decision.get('set',{})]: pending.pop(key,None)
  for key,reason in decision.get('unresolved',{}).items():
   if key not in valid or not isinstance(reason,str) or not reason.strip():
    raise ValueError(('invalid unresolved attribute',name,key))
   pending[key]=reason
  for key in decision.get('remove',[]):
   if key not in valid: raise ValueError((name,key))
   row['attributes'].pop(key,None)
  for key,values in decision.get('set',{}).items():
   if key not in valid or not values or len(values)!=len(set(values)) or not set(values)<=valid[key]:
    raise ValueError((name,key,values))
   row['attributes'][key]=values
  if 'profiles' in decision:
   for profile in decision['profiles']:
    for key,values in profile.items():
     if key not in valid or len(values)!=len(set(values)) or not set(values)<=valid[key]:
      raise ValueError((name,key,values))
     if values and not set(values)<=set(row['attributes'].get(key,[])):
      raise ValueError(('profile differs from category',name,key,values))
   row['profiles']=decision['profiles']
  if 'recommendation_hints' in decision:
   for hint in decision['recommendation_hints']:
    if not hint.get('description') or not hint.get('when'): raise ValueError(('invalid hint',name))
    for key,values in hint['when'].items():
     if key not in valid or not values or not set(values)<=set(row['attributes'].get(key,[])):
      raise ValueError(('invalid hint condition',name,key,values))
   row['recommendation_hints']=decision['recommendation_hints']

for name,pending in unresolved.items():
 for key in pending:
  if by_name[name]['attributes'].get(key):
   raise ValueError(('unresolved attribute cannot be a definite tag',name,key))

# Meal pace is about typical ways to eat a category, not prices, party size,
# or a promised wait time. Unclassified categories remain eligible for both.
pace_review=json.loads(Path(__file__).with_name('outside-category-meal-pace.json').read_text(encoding='utf-8'))
pace_seen=set()
for pace,values in [('quick',['quick']),('leisure',['leisure']),('both',['quick','leisure'])]:
 for name in pace_review[pace]:
  if name not in by_name or name in pace_seen: raise ValueError(('meal pace category',name))
  pace_seen.add(name)
  by_name[name]['attributes']['meal_pace']=values

# Stable coarse ordering avoids changing results during an interaction.
common=set(names('川菜、湘菜、东北菜、粤菜、家常菜、川渝火锅、铜锅涮肉、烤串、韩式烤肉、烤鱼、麻辣香锅、黄焖鸡、盖浇饭、炒饭、兰州牛肉面、重庆小面、螺蛳粉、麻辣烫、饺子、包子、汉堡炸鸡、披萨、寿司、卤味熟食、奶茶、咖啡'))
for index,r in enumerate(rows):
 r['common']=r['name'] in common
 r['rank']=1000-index
output={'schemaVersion':1,'scope':'餐饮类别；代表性体验不等于类别内所有菜单','categories':rows}
path=Path(__file__).resolve().parents[1]/'public/assets/outside-categories.json'
path.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(f'{len(rows)} categories → {path}')
