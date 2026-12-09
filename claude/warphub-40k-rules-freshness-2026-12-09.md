# Warhammer 40,000 — декабрьское обновление GW v1.7

Рабочая ветка: `data/40k-v1.7` от `roster-builder` (`65d8d6f`) с актуальным `main` (`f72ae61`).

## Источники

- [GW Munitorum Field Manual v1.7](https://40k-rules.warhammer-community.com/en), 09.12.2026.
- [GW Update Log v1.7](https://40k-rules.warhammer-community.com/en/update-log), 09.12.2026. SHA‑256 текста основного блока в UTF‑8: `c8477f06b83d4bfaa2882609df89e16c9bcc1b96aa8fae6c354283eff0aa5714`.
- Страницы Faction Updates сопоставлены с общим журналом. В журнале 276 уникальных фракционных карточек, 256 совпали со страницами фракций. Для остальных используется общий журнал. В выпусках более ранних дат данные не заменялись.
- WH Rules показывает версию данных 995 (MFM 1.6). Сохранённый снимок Warmind тоже относится к MFM 1.6. Его расхождения остаются предметом сверки.

## Подготовлено

- `curated.json → officialUpdates` запускается после базовых обновлений в общем пути импорта и восстановления. Снимок проверяется по SHA‑256. Для каждой правки проверяются идентификаторы записей и предыдущее или уже установленное значение. Вся серия проверяется перед изменением данных.
- `gw-mfm-1.7-staged.json` содержит 509 правок очков и DP, 87 правок числовых полей оружия и четыре правки текстов правил. Стоимость сопоставлена по названиям, размерам и ступеням с проверкой прежнего числа по дельте GW. Для оружия сопоставлены юнит и конкретный профиль. Ключевые слова оружия требуют отдельной сверки.
- Правила детачментов в снимке: Chaos Knights → Traitoris Lance → Paragons of Terror и Genestealer Cults → Biosanctic Broodsurge → Hypermorphic Fury. Также внесены две правки Cult Ambush у Genestealer Cults. Русский текст этих правок предстоит обновить.
- Набор отключён в `curated.json`, пока сверяется остальной релиз.

## Открытые пункты

- 78 ценовых строк требуют отдельного сопоставления после устранения повторов общих цен и добавления подтверждённых цен по орденам. Среди причин есть дубли на страницах разных орденов, отличающиеся старые значения и несколько вариантов стоимости одного инфолиста.
- Довести таблицы правил армий, детачментов, обновлённых инфолистов, оружия, стратагем, улучшений и глоссария до состояния «прежнее значение → новое значение». FAQ вести отдельно от Errata. Возможные переименования и состав новых или убранных инфолистов подтвердить до применения.
- Две формулировки Emergency Disembark §18.05 в журнале GW оставлены для сверки с актуальным текстом Core Rules.
- После внесения новых текстов обновить русские оверлеи, проверить пробелы перевода и глоссарий, затем снова прогнать тесты данных, типы и ESLint.

## Сверка с полным текстом Core Rules

- [Core Rules v1.7](https://40k-rules.warhammer-community.com/en/core-rules), 09.12.2026. SHA‑256 снимка видимого текста в UTF‑8: `f63b018a98ab4b462e32adf8662e8d56e7b1c08470c07baddd2038375cbf1b8e`. Для HTML используются номера параграфов.
- §18.05 подтверждает дистанцию высадки 6″ с размещением в пределах 3″ по возможности. Ранняя формулировка «как можно ближе» остаётся в журнале, но в действующем тексте §18.05 её нет.
- §12.08 также расходится с декабрьской карточкой. В полном тексте последовательный выбор ещё не дравшихся противников относится к Engaging Consolidation. Карточка журнала помещает его в Ongoing Consolidation. Обе позиции зафиксированы.
- В глоссарий RU/EN вошли §09.07, §18.05, §24.18 и §24.35. В калькуляторе атаки Stealth отделён от обычного укрытия. Проверка попадания учитывает, что Ignores Cover бессилен против цели со Stealth.
- §01.02.06, §01.02.12, §01.04.06, §13.09, Solid Terrain, §17.01 и §17.03 входят в дальнейшую сверку полного набора подсказок и поведения режима игры. FAQ сверяется отдельно.

## Event Companion v1.4 — карты поля боя

Сверены все 45 сочетаний пары и варианта по страницам 9–53 [официального PDF](https://assets.warhammer-community.com/eng_09-12_warhammer40k_event_companion-nhuujbdwr1-bkjc4crzf4.pdf). На странице 7 подтверждены 26 изменённых схем. Версии 40kdc-data 1.4.5 в приложении и 1.5.5 из репозитория от 8 декабря дают одинаковые типы деплоя, цели и направляющие для всех 45 вариантов. Проверенная [карта Rapid Ingress](https://rapidingress.com/40k-layout-reference/direa) ссылается на августовское обновление.

На 26 карточках добавлена ссылка на конкретную страницу GW и пометка о предыдущей версии схемы. Интерактивная геометрия этих карточек требует оцифровки растровых карт. Цветовые маски дают предварительное совпадение типа деплоя с одним из шести шаблонов приложения. Для переноса нужны независимо сверенные полигоны террейна, стены, цели и направляющие.

| Страница GW | Карта WarpHub | Старый деплой | Кандидат по зонам GW |
| --- | --- | --- | --- |
| 10 | bm-take-vs-take-02 | dawn-of-war | search-and-destroy |
| 11 | bm-take-vs-take-03 | search-and-destroy | dawn-of-war |
| 12 | bm-take-vs-purge-01 | sweeping-engagement | hammer-and-anvil |
| 14 | bm-take-vs-purge-03 | hammer-and-anvil | sweeping-engagement |
| 15 | bm-take-vs-disrupt-01 | sweeping-engagement | hammer-and-anvil |
| 16 | bm-take-vs-disrupt-02 | crucible-of-battle | crucible-of-battle |
| 17 | bm-take-vs-disrupt-03 | hammer-and-anvil | sweeping-engagement |
| 19 | bm-take-vs-recon-02 | dawn-of-war | search-and-destroy |
| 20 | bm-take-vs-recon-03 | search-and-destroy | dawn-of-war |
| 23 | bm-take-vs-prio-03 | dawn-of-war | dawn-of-war |
| 26 | bm-purge-vs-purge-03 | sweeping-engagement | sweeping-engagement |
| 27 | bm-purge-vs-disrupt-01 | search-and-destroy | search-and-destroy |
| 31 | bm-purge-vs-recon-02 | dawn-of-war | crucible-of-battle |
| 32 | bm-purge-vs-recon-03 | crucible-of-battle | dawn-of-war |
| 33 | bm-purge-vs-assets-01 | dawn-of-war | hammer-and-anvil |
| 35 | bm-purge-vs-assets-03 | hammer-and-anvil | dawn-of-war |
| 39 | bm-disrupt-vs-recon-01 | tipping-point | tipping-point |
| 40 | bm-disrupt-vs-recon-02 | dawn-of-war | search-and-destroy |
| 41 | bm-disrupt-vs-recon-03 | search-and-destroy | sweeping-engagement |
| 42 | bm-disrupt-vs-assets-01 | sweeping-engagement | search-and-destroy |
| 43 | bm-disrupt-vs-assets-02 | tipping-point | tipping-point |
| 44 | bm-disrupt-vs-assets-03 | search-and-destroy | sweeping-engagement |
| 45 | bm-recon-vs-recon-01 | sweeping-engagement | tipping-point |
| 47 | bm-recon-vs-recon-03 | tipping-point | sweeping-engagement |
| 51 | bm-assets-vs-assets-01 | sweeping-engagement | tipping-point |
| 53 | bm-assets-vs-assets-03 | tipping-point | sweeping-engagement |

## Сверка перед релизом — 10 декабря

Пакет содержит 600 проверенных изменений полей. Поправка Determined Acquisition внесена в карточку миссии и её источник сборки по стр. 4 Event Companion v1.4. FAQ, обновление русских оверлеев новых фракционных правил и оцифровка 26 раскладок остаются открытыми. Семантика разъяснений в этот пакет автоматически не переносится.

| Армия | Объект | Размер или опция | Ступень | Было GW | Стало GW |
| --- | --- | --- | --- | ---: | ---: |
| Adepta Sororitas | REPENTIA SQUAD | 10 models | YOUR 1ST TO 2ND UNITS COST | 140 | 150 |
| Adeptus Custodes | CUSTODIAN WARDENS | 2 models | YOUR 1ST TO 2ND UNITS COST | 200 | 190 |
| Adeptus Custodes | CUSTODIAN WARDENS | 3 models | YOUR 1ST TO 2ND UNITS COST | 295 | 285 |
| Adeptus Custodes | GYRFALCON JETBIKE SODALITY | 2 models | YOUR 1ST TO 2ND UNITS COST | 260 | 250 |
| Adeptus Custodes | PALLAS GRAV-ATTACK | 1 model | YOUR 1ST TO 2ND UNITS COST | 135 | 125 |
| Adeptus Custodes | TELEMON HEAVY DREADNOUGHT | 1 model | YOUR 1ST TO 2ND UNITS COST | 280 | 290 |
| Aeldari | FIRE PRISM | 1 model | YOUR 1ST TO 2ND UNITS COST | 150 | 140 |
| Astra Militarum | TEMPESTUS SCIONS | 5 models | YOUR UNIT COSTS | 75 | 70 |
| Black Templars | CHAPLAIN ON BIKE | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Black Templars | COMPANY HEROES | 4 models | YOUR 1ST UNIT COSTS | 125 | 135 |
| Black Templars | LAND SPEEDER | 1 model | YOUR 1ST TO 2ND UNITS COST | 105 | 115 |
| Blood Angels | CHAPLAIN ON BIKE | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Blood Angels | COMPANY HEROES | 4 models | YOUR 1ST UNIT COSTS | 125 | 135 |
| Blood Angels | IMPULSOR | 1 model | YOUR 1ST TO 3RD UNITS COST | 70 | 90 |
| Blood Angels | IMPULSOR | 1 model | YOUR 4TH + UNIT COSTS | 80 | 100 |
| Blood Angels | LAND SPEEDER | 1 model | YOUR 1ST TO 2ND UNITS COST | 105 | 115 |
| Blood Angels | LIBRARIAN IN PHOBOS ARMOUR | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Blood Angels | REPULSOR | 1 model | YOUR 1ST TO 2ND UNITS COST | 190 | 200 |
| Blood Angels | REPULSOR | 1 model | YOUR 3RD + UNIT COSTS | 210 | 220 |
| Blood Angels | REPULSOR EXECUTIONER | 1 model | YOUR 1ST TO 2ND UNITS COST | 260 | 270 |
| Blood Angels | REPULSOR EXECUTIONER | 1 model | YOUR 3RD + UNIT COSTS | 280 | 290 |
| Dark Angels | RAVENWING COMMAND SQUAD | 3 models | YOUR 1ST UNIT COSTS | 115 | 135 |
| Dark Angels | CHAPLAIN ON BIKE | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Dark Angels | COMPANY HEROES | 4 models | YOUR 1ST UNIT COSTS | 125 | 135 |
| Dark Angels | IMPULSOR | 1 model | YOUR 1ST TO 3RD UNITS COST | 70 | 90 |
| Dark Angels | IMPULSOR | 1 model | YOUR 4TH + UNIT COSTS | 80 | 100 |
| Dark Angels | LAND SPEEDER | 1 model | YOUR 1ST TO 2ND UNITS COST | 105 | 115 |
| Dark Angels | LIBRARIAN IN PHOBOS ARMOUR | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Dark Angels | REPULSOR | 1 model | YOUR 1ST TO 2ND UNITS COST | 190 | 200 |
| Dark Angels | REPULSOR | 1 model | YOUR 3RD + UNIT COSTS | 210 | 220 |
| Dark Angels | REPULSOR EXECUTIONER | 1 model | YOUR 1ST TO 2ND UNITS COST | 260 | 270 |
| Dark Angels | REPULSOR EXECUTIONER | 1 model | YOUR 3RD + UNIT COSTS | 280 | 290 |
| Death Guard | MALIGNANT PLAGUECASTER | 1 model | YOUR 1ST TO 2ND UNITS COST | 60 | 75 |
| Death Guard | MYPHITIC BLIGHT-HAULERS | 1 model | YOUR 1ST TO 2ND UNITS COST | 95 | 105 |
| Deathwatch | CHAPLAIN ON BIKE | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Deathwatch | COMPANY HEROES | 4 models | YOUR 1ST UNIT COSTS | 125 | 135 |
| Deathwatch | IMPULSOR | 1 model | YOUR 1ST TO 3RD UNITS COST | 70 | 90 |
| Deathwatch | IMPULSOR | 1 model | YOUR 4TH + UNIT COSTS | 80 | 100 |
| Deathwatch | LAND SPEEDER | 1 model | YOUR 1ST TO 2ND UNITS COST | 105 | 115 |
| Deathwatch | LIBRARIAN IN PHOBOS ARMOUR | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Deathwatch | REPULSOR | 1 model | YOUR 1ST TO 2ND UNITS COST | 190 | 200 |
| Deathwatch | REPULSOR | 1 model | YOUR 3RD + UNIT COSTS | 210 | 220 |
| Deathwatch | REPULSOR EXECUTIONER | 1 model | YOUR 1ST TO 2ND UNITS COST | 260 | 270 |
| Deathwatch | REPULSOR EXECUTIONER | 1 model | YOUR 3RD + UNIT COSTS | 280 | 290 |
| Imperial Agents | SISTERS OF BATTLE IMMOLATOR | 1 model | YOUR 1ST TO 3RD UNITS COST | 105 | 115 |
| Orks | GRETCHIN | 20 models | YOUR UNIT COSTS | 80 | 90 |
| Space Marines | CHAPLAIN ON BIKE | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Space Marines | COMPANY HEROES | 4 models | YOUR 1ST UNIT COSTS | 125 | 135 |
| Space Marines | IMPULSOR | 1 model | YOUR 1ST TO 3RD UNITS COST | 70 | 90 |
| Space Marines | IMPULSOR | 1 model | YOUR 4TH + UNIT COSTS | 80 | 100 |
| Space Marines | LAND SPEEDER | 1 model | YOUR 1ST TO 2ND UNITS COST | 105 | 115 |
| Space Marines | LIBRARIAN IN PHOBOS ARMOUR | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Space Marines | REPULSOR | 1 model | YOUR 1ST TO 2ND UNITS COST | 190 | 200 |
| Space Marines | REPULSOR | 1 model | YOUR 3RD + UNIT COSTS | 210 | 220 |
| Space Marines | REPULSOR EXECUTIONER | 1 model | YOUR 1ST TO 2ND UNITS COST | 260 | 270 |
| Space Marines | REPULSOR EXECUTIONER | 1 model | YOUR 3RD + UNIT COSTS | 280 | 290 |
| Space Wolves | CHAPLAIN ON BIKE | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Space Wolves | COMPANY HEROES | 4 models | YOUR 1ST UNIT COSTS | 125 | 135 |
| Space Wolves | IMPULSOR | 1 model | YOUR 1ST TO 3RD UNITS COST | 70 | 90 |
| Space Wolves | IMPULSOR | 1 model | YOUR 4TH + UNIT COSTS | 80 | 100 |
| Space Wolves | LAND SPEEDER | 1 model | YOUR 1ST TO 2ND UNITS COST | 105 | 115 |
| Space Wolves | LIBRARIAN IN PHOBOS ARMOUR | 1 model | YOUR 1ST TO 2ND UNITS COST | 75 | 85 |
| Space Wolves | REPULSOR | 1 model | YOUR 1ST TO 2ND UNITS COST | 190 | 200 |
| Space Wolves | REPULSOR | 1 model | YOUR 3RD + UNIT COSTS | 210 | 220 |
| Space Wolves | REPULSOR EXECUTIONER | 1 model | YOUR 1ST TO 2ND UNITS COST | 260 | 270 |
| Space Wolves | REPULSOR EXECUTIONER | 1 model | YOUR 3RD + UNIT COSTS | 280 | 290 |
| Thousand Sons | DAEMON PRINCE OF TZEENTCH WITH WINGS | 1 model | YOUR 1ST TO 2ND UNITS COST | 170 | 160 |
| Black Templars | ASSAULT BRETHREN | Furious Assault (Upgrade) | ENHANCEMENTS | 10 | 15 |
| Black Templars | ASSAULT BRETHREN | Imperium’s Sword | ENHANCEMENTS | 20 | 30 |
| Blood Angels | ASSAULT BRETHREN | Furious Assault (Upgrade) | ENHANCEMENTS | 10 | 15 |
| Blood Angels | ASSAULT BRETHREN | Imperium’s Sword | ENHANCEMENTS | 20 | 30 |
| Dark Angels | ASSAULT BRETHREN | Furious Assault (Upgrade) | ENHANCEMENTS | 10 | 15 |
| Dark Angels | ASSAULT BRETHREN | Imperium’s Sword | ENHANCEMENTS | 20 | 30 |
| Deathwatch | ASSAULT BRETHREN | Furious Assault (Upgrade) | ENHANCEMENTS | 10 | 15 |
| Deathwatch | ASSAULT BRETHREN | Imperium’s Sword | ENHANCEMENTS | 20 | 30 |
| Space Wolves | ASSAULT BRETHREN | Furious Assault (Upgrade) | ENHANCEMENTS | 10 | 15 |
| Space Wolves | ASSAULT BRETHREN | Imperium’s Sword | ENHANCEMENTS | 20 | 30 |

Отдельный конфликт сопоставления Imperial Agents: две цены для одной ступени Sisters of Battle Immolator. Требуется проверить контекст обеих записей GW и тип выбора.
