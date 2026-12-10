# “吃外面的”数据与算法

2026-12-03 从用户指定的“今天吃什么”项目导出 7,032 种食物、8,894 个具体版本。`public/assets/outside-foods.json` 保存菜名、版本、口味与结构标签、搭配和寻找方向，以及问答规则；不包含完整食谱、抓取原文、照片、用户收藏或个人数据。文件内记录源数据库校验和与构建日期。

`app/outside-food.ts` 为原推荐逻辑的前端实现。筛选在同一具体版本上计算；体验标签未知时不虚构属性，已知冲突排除。问题支持多选，最多 15 题，按剩余候选继续细分。`tests/fixtures/outside-food-parity.json` 为从原 Python 实现生成的 85 组过滤与排序对照结果。

界面重新使用饭桶北大的字体、配色、图标、排版和动效，没有移植原项目的图片或字体文件。

2026-12-03 核对并同步上游熟食入口：酱鸭脖、卤味拼盘、卤鸭翅、酱鸭翅、卤鸭掌、泡椒鸭掌、盐水鸭掌共 7 种食物、16 个具体版本增加小吃入口，同时保留原菜肴入口。找店提示补为卤味店、熟食档或家常菜馆，搭配说明同时覆盖小吃与配餐。总食物数与版本数不变，未增加休闲零食或商家品牌条目。

核对记录在源项目 `config/serving_context_reviews.json`，每条绑定原来源指纹。原配方和菜单 B053/B054/B056/B061/B063/B077 分别保留各自的口味、温度和食材信息。公开的[绝味产品页](https://www.juewei.cn/app/page/product/sign.html)与[周黑鸭产品页](https://www.zhouheiya.cn/qidiaochanpin.html)用于交叉核对熟食形态，不将品牌配方或口味套用到现有版本。名称仍按食物身份去重；“酱鸭脖”及“黑鸭风味卤鸭脖”保留为同种食物下的具体版本。

## 上游来源

- [Liu-cloud136/biandang](https://github.com/Liu-cloud136/biandang)：菜名、食材和结构信息，MIT，Copyright (c) 2026 biandang contributors。
- [Jiayu-zheng1/EveryDay_Food](https://github.com/Jiayu-zheng1/EveryDay_Food)：作者自有数据为 MIT，Copyright (c) 2026 Jiayu Zheng；导入 HowToCook 的记录按上游 Unlicense。
- [Anduin2017/HowToCook](https://github.com/Anduin2017/HowToCook)：Unlicense。仅导出归一化名称和属性，不复制完整食谱。

## MIT License

Copyright (c) 2026 biandang contributors

Copyright (c) 2026 Jiayu Zheng

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Unlicense

This is free and unencumbered software released into the public domain.

Anyone is free to copy, modify, publish, use, compile, sell, or
distribute this software, either in source code form or as a compiled
binary, for any purpose, commercial or non-commercial, and by any
means.

In jurisdictions that recognize copyright laws, the author or authors
of this software dedicate any and all copyright interest in the
software to the public domain. We make this dedication for the benefit
of the public at large and to the detriment of our heirs and
successors. We intend this dedication to be an overt act of
relinquishment in perpetuity of all present and future rights to this
software under copyright law.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS BE LIABLE FOR ANY CLAIM, DAMAGES OR
OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.

For more information, please refer to <https://unlicense.org>
