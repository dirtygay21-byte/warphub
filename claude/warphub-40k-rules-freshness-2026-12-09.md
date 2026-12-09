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
- Правила детачментов в снимке: Chaos Knights → Traitoris Lance → Paragons of Terror и Genestealer Cults → Biosanctic Broodsurge → Hypermorphic Fury. Также внесены две правки Cult Ambush у Genestealer Cults. Для этих четырёх правил подготовлен перевод WarpHub. При сборке поверх WH Rules 995 он применяется только при совпадении отпечатка обновлённого английского текста.
- Набор отключён в `curated.json`, пока сверяется остальной релиз.

## Открытые пункты

- цены союзников проверены после устранения повторов общих цен и добавления подтверждённых цен по орденам. Среди причин есть дубли на страницах разных орденов, отличающиеся старые значения и несколько вариантов стоимости одного инфолиста.
- Довести таблицы правил армий, детачментов, обновлённых инфолистов, оружия, стратагем, улучшений и глоссария до состояния «прежнее значение → новое значение». FAQ вести отдельно от Errata. Возможные переименования и состав новых или убранных инфолистов подтвердить до применения.
- Две формулировки Emergency Disembark §18.05 в журнале GW оставлены для сверки с актуальным текстом Core Rules.
- После внесения новых текстов обновить русские оверлеи, проверить пробелы перевода и глоссарий, затем снова прогнать тесты данных, типы и ESLint.

## Сверка с полным текстом Core Rules

- [Core Rules v1.7](https://40k-rules.warhammer-community.com/en/core-rules), 09.12.2026. SHA‑256 снимка видимого текста в UTF‑8: `f63b018a98ab4b462e32adf8662e8d56e7b1c08470c07baddd2038375cbf1b8e`. Для HTML используются номера параграфов.
- §18.05 подтверждает дистанцию высадки 6″ с размещением в пределах 3″ по возможности. Ранняя формулировка «как можно ближе» остаётся в журнале, но в действующем тексте §18.05 её нет.
- §12.08 также расходится с декабрьской карточкой. В полном тексте последовательный выбор ещё не дравшихся противников относится к Engaging Consolidation. Карточка журнала помещает его в Ongoing Consolidation. Обе позиции зафиксированы в отчёте. Подсказки RU/EN для обоих режимов следуют структурированному полному тексту §12.08. Движок боя этим изменением не затронут.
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

Пакет содержит 822 проверенных изменений полей. Поправка Determined Acquisition внесена в карточку миссии и её источник сборки по стр. 4 Event Companion v1.4. FAQ, обновление русских оверлеев новых фракционных правил и оцифровка 26 раскладок остаются открытыми. Семантика разъяснений в этот пакет автоматически не переносится.

| Армия | Объект | Размер или опция | Ступень | Было GW | Стало GW |
| --- | --- | --- | --- | ---: | ---: |

GW разделяет две таблицы Sisters of Battle Immolator. За Imperial Agents применяется 100/110, эта таблица подготовлена. Для состава «Every model has the Imperium keyword» цены 115/125. В WarpHub есть отдельные инфолисты ally:agents. Восемь фракций получают в них 115/125, а собственный инфолист Imperial Agents получает 100/110. На странице GW дельта для четвёртой союзной копии отсчитывается от 100, тогда как в предыдущих данных WarpHub было 115. Этот конфликт прежних значений зафиксирован; новое значение 125 подтверждено напрямую. У Assault Brethren общие цены Furious Assault 15 и Imperium’s Sword 30 подтверждены на всех шести страницах и уже представлены общими записями.

Repentia Squad: общая таблица 70/140 заменена на 70/150 для первых двух копий и 80/160 с третьей копии. Источник — страница очков Adepta Sororitas в MFM v1.7.

Повторная сверка MFM v1.7 закрыла 65 строк цен с учётом общих инфолистов орденов. Полные таблицы сверены по размерам и ступеням. Цены дополнительных вариантов снаряжения требуют отдельного сопоставления с их опциями в приложении.

## Strategic Commander и Tactical Leader

Добавлены подтверждённые обновления для 128 инфолистов со Strategic Commander и 32 инфолистов с заменой способности на Tactical Leader. Сохранены названия и идентификаторы юнитов. Для написания Aterius в списках взято сопоставление с Asterius по отдельным карточкам 204 и 289 того же журнала. Exalted Sorcerer on Disk of Tzeentch в карточке 368 отличается от текущего Exalted Sorcerer on Disc of Tzeentch и оставлен для отдельного подтверждения. В карточки детачментов перенесены условия выдачи Strategic Commander (193, 331, 332). Для Houndpack Lance движок сохраняет выбор трёх WAR DOG, применяет CHARACTER и Strategic Commander и проверяет право на Warlord и Enhancements.

## Дополнительные правила детачментов

Сверены 15 правок текстов RU/EN по карточкам 132, 140, 142, 153, 186, 191, 193, 194, 242, 245, 248, 317, 321, 331 и 332. Для Recon Element журнал называет способность Master of Camouflage, в текущих данных она называется Masters of Camouflage. Эта строка вынесена на отдельную сверку названия.

## Пробное применение декабрьского набора

Штатный путь восстановления данных с включённым в памяти MFM 1.7 прошёл проверку всех 822 правок. При применении изменятся 24 файла фракций и индекс. Повторное применение к обновлённым данным даёт 0 правок. Интеграционный тест Houndpack Lance использует тот же официальный снимок. Файл конфигурации сохраняет текущий статус набора до завершения сверки.

## Сверка русских текстов v1.7

На пробной сборке проверен 71 русский оверлей для армейских правил, способностей инфолистов и детачментов. Все записи совпали с отпечатками обновлённых английских текстов. Проверены 128 новых ссылок на Strategic Commander. Они ведут к русскому тексту правила. Генератор теперь учитывает официальные переводы армейских правил при подсчёте покрытия, включая Strategic Commander, который раньше ошибочно попадал в список пробелов. Проверка относится к подготовленному набору v1.7.

### Проверка декабрьских векторов Rapid Ingress

В актуальной галерее Rapid Ingress опубликован набор из 45 векторных схем. Сопоставление выполнено по паре Force Dispositions и варианту A/B/C. На всех 26 изменённых страницах тип зоны совпал с кандидатом, полученным из цветовой маски PDF GW. На остальных 19 страницах тип совпал с текущим WarpHub. Для сравнения контуров использовались центры клеток 1″ на поле 60″ × 44″. Отражение по поперечной оси учитывалось при сопоставлении формы. Стороны атакующего и защитника, точки целей, геометрия террейна и размеры требуют отдельной проверки.

На страницах 16 и 31 контуры Crucible of Battle отличаются от шаблона WarpHub в семи контрольных точках. На остальных 24 изменённых страницах множество точек внутри зон совпало. Это проверка с шагом 1″, поэтому совпадение не подтверждает точность отдельных вершин.

- [Официальный Event Companion v1.4](https://assets.warhammer-community.com/eng_09-12_warhammer40k_event_companion-nhuujbdwr1-bkjc4crzf4.pdf). Повторно скачанный PDF совпадает с SHA‑256 из снимка.
- [Геометрия Rapid Ingress](https://rapidingress.com/terrain-data-11e.js), SHA‑256 `33bce3ee3f1ae3b6ceac41b8baa519efcad8aff6d0b736715f27535b6f43ace2`.
- [Размеры Rapid Ingress](https://rapidingress.com/measurements-11e.js), SHA‑256 `93959777ac4c510a30cc193486bef1a915c9b82765c988e804c933a00687463b`.

| Стр. GW | Карта WarpHub | Rapid Ingress | Тип деплоя | Различающихся точек | Линий размеров | Участков террейна | Целей |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 10 | bm-take-vs-take-02 | TH-TH-B | search-and-destroy | 0 | 19 | 16 | 5 |
| 11 | bm-take-vs-take-03 | TH-TH-C | dawn-of-war | 0 | 23 | 16 | 5 |
| 12 | bm-take-vs-purge-01 | PF-TH-A | hammer-and-anvil | 0 | 19 | 16 | 6 |
| 14 | bm-take-vs-purge-03 | PF-TH-C | sweeping-engagement | 0 | 22 | 16 | 6 |
| 15 | bm-take-vs-disrupt-01 | DI-TH-A | hammer-and-anvil | 0 | 19 | 16 | 6 |
| 16 | bm-take-vs-disrupt-02 | DI-TH-B | crucible-of-battle | 7 | 19 | 16 | 6 |
| 17 | bm-take-vs-disrupt-03 | DI-TH-C | sweeping-engagement | 0 | 24 | 16 | 6 |
| 19 | bm-take-vs-recon-02 | RE-TH-B | search-and-destroy | 0 | 21 | 16 | 5 |
| 20 | bm-take-vs-recon-03 | RE-TH-C | dawn-of-war | 0 | 23 | 16 | 5 |
| 23 | bm-take-vs-prio-03 | PA-TH-C | dawn-of-war | 0 | 21 | 16 | 6 |
| 26 | bm-purge-vs-purge-03 | PF-PF-C | sweeping-engagement | 0 | 25 | 16 | 6 |
| 27 | bm-purge-vs-disrupt-01 | DI-PF-A | search-and-destroy | 0 | 19 | 16 | 6 |
| 31 | bm-purge-vs-recon-02 | PF-RE-B | crucible-of-battle | 7 | 19 | 16 | 6 |
| 32 | bm-purge-vs-recon-03 | PF-RE-C | dawn-of-war | 0 | 20 | 16 | 6 |
| 33 | bm-purge-vs-assets-01 | PA-PF-A | hammer-and-anvil | 0 | 19 | 16 | 6 |
| 35 | bm-purge-vs-assets-03 | PA-PF-C | dawn-of-war | 0 | 23 | 16 | 6 |
| 39 | bm-disrupt-vs-recon-01 | DI-RE-A | tipping-point | 0 | 25 | 16 | 6 |
| 40 | bm-disrupt-vs-recon-02 | DI-RE-B | search-and-destroy | 0 | 15 | 16 | 6 |
| 41 | bm-disrupt-vs-recon-03 | DI-RE-C | sweeping-engagement | 0 | 24 | 16 | 6 |
| 42 | bm-disrupt-vs-assets-01 | DI-PA-A | search-and-destroy | 0 | 20 | 16 | 6 |
| 43 | bm-disrupt-vs-assets-02 | DI-PA-B | tipping-point | 0 | 24 | 16 | 6 |
| 44 | bm-disrupt-vs-assets-03 | DI-PA-C | sweeping-engagement | 0 | 25 | 16 | 6 |
| 45 | bm-recon-vs-recon-01 | RE-RE-A | tipping-point | 0 | 23 | 16 | 6 |
| 47 | bm-recon-vs-recon-03 | RE-RE-C | sweeping-engagement | 0 | 22 | 16 | 6 |
| 51 | bm-assets-vs-assets-01 | PA-PA-A | tipping-point | 0 | 24 | 16 | 5 |
| 53 | bm-assets-vs-assets-03 | PA-PA-C | sweeping-engagement | 0 | 26 | 16 | 5 |
