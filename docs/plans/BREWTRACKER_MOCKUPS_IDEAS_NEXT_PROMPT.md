# Maketu idejas nākamajiem BrewTracker Pro posmiem

Šis ir maketu pārskats un iespējamā darba uzdevuma teksts. Šeit aprakstītās jaunās funkcijas šajā izmaiņu kopā nav ieviestas. Esošās darbības un dati paliek avota patiesība; maketu demonstrācijas skaitļi nav produkcijas dati.

## Ko rāda pievienotie maketi

- **Tvertņu sākumlapa:** šodienas darba kopsavilkums, aizņemto tvertņu prioritāšu kartītes, procesa posmu indikatori, pēdējie faktiskie mērījumi, viena pieskāriena mērījuma sākšana, mazgāšanas stāvoklis un brīvo tvertņu režģis.
- **Partijas/mērījuma skats:** iepriekšējā mērījuma konteksts, datuma un laika īsceļi, skaidras lauku kļūdas, CO₂ metodes izvēle, ar mērījumu sasaistītas darbības, lokāli saglabāts melnraksts, foto poga un poga saglabāšanai un pārejai uz nākamo tvertni. Foto funkcija ir tikai maketa ideja, un tā ir ārpus pašreizējā darba tvēruma.
- **Analīze:** viena aktīvā alus faktiskā līkne ar savienotiem mērījumu punktiem, atsevišķa pabeigto partiju vidējā un izkliedes josla, pašreizējās fermentācijas dienas marķieris, faktiski reģistrēto darbību vertikāles un spiediena/CO₂ mērķu atsauces. Izmērīts, aprēķināts un prognozēts ir skaidri atdalīts.
- **Karbonizācijas palīgs:** faktiski CBox mērījumi pret teorētisko līdzsvaru, starpības attēlojums, spiediena robežas un pieņēmumu saraksts. Kalibrācijas punktiem jāpaliek auditējamiem un tie nedrīkst aizstāt faktisko CBox mērījumu vai iekārtas/PRV/spundes zemāko robežu.
- **Darbu plāns:** šodienas, kavētie un tuvāko dienu darbi, pieņemšana/atlikšana/izlaišana ar iemeslu, vēlāko darbu prognoze un nedēļas nogales brīdinājumi. Prognozes rādāmas tikai tad, ja vēsturiskie datumi un darbību secība ir pietiekami droši.
- **Operatora PIN:** izvēles kartītes, PIN ciparu tastatūra, pārbaudes/kļūdas stāvoklis, bloķēšanas informācija un aktīvās sesijas maiņa. Jāsaglabā servera PIN pārbaude, sesijas atsaukšana un audita žurnāls.
- **Iestatījumi:** sistēmas pārbaudes kopsavilkums, sinhronizācijas un migrācijas statuss, operatoru darbības, ierīces/automātiskās bloķēšanas iestatījumi, rezerves kopijas eksports un testa vidē veikta atjaunošanas pārbaude, importa sadaļa un skaidri aizsargāta dzēšanas zona.
- **Tvertņu kalendārs:** horizontāla dienu ass, katras tvertnes rūgšanas/darbību/filtrēšanas/mazgāšanas joslas, brīvie logi un atsevišķi “nav datuma/prognozes” stāvokļi. Kalendārs rāda plānošanas aplēses, nevis garantētus datumus.
- **PDF:** divu A4 lapu atskaite ar partijas vadības kopsavilkumu, līknēm, tabulu, darbībām un tikai skaidri marķētām faktiskām vai aprēķinātām vērtībām. Lietotāja lūgums noņemt QR kodus ir noteicošs: QR PDF maketā neiekļaut.

## Ieteicamā ieviešanas secība

1. Pabeigt analīzes līkņu un vēstures vizuālu pārbaudi ar esošiem datiem, pārliecinoties, ka savienojums neizdomā starppunktus un tukši lauki paliek tukši.
2. Saskaņot tvertņu kartīšu un partijas/mērījuma skata blīvumu un prioritāšu secību mobilajā un darbvirsmas platumā.
3. Ievies tikai trūkstošos darbu plāna un tvertņu kalendāra elementus, ar testiem nedēļas nogalei, atpakaļdatumiem un gadījumiem bez prognozes.
4. Pārbaudīt karbonizācijas atsauces ar fizikas vienībtestiem un saglabāt zemākā aprīkojuma/PRV/spundes limita dominanci.
5. Salāgot PIN, iestatījumu un PDF izskatu ar maketiem, nepārveidojot servera sesiju, audita, rezerves kopijas vai piekļuves drošību.

Katram posmam vispirms pārbaudīt esošo implementāciju, izvairīties no dublētas funkcijas ieviešanas, atjaunināt dokumentāciju un testus, un tikai pēc vietējām pārbaudēm apsvērt izvietošanu. Ražošanas DB migrācijas nedrīkst palaist bez atsevišķas pārbaudes un apstiprinātas secības.

## Kopējamais ieviešanas prompt

```text
Turpini BrewTracker Pro 2.0 UI/UX darbu, balstoties uz docs/plans/BREWTRACKER_UI_UX_2_PLAN.md, BREWTRACKER_OPERATIONAL_EXCELLENCE_PLAN.md un docs/plans/BREWTRACKER_MOCKUPS_IDEAS_NEXT_PROMPT.md. Vispirms pārbaudi git stāvokli un esošo kodu/testus; neievies funkciju, kas jau darbojas.

Ievies tikai atlasīto posmu no maketu idejām un saskaņo tā vizuālo hierarhiju ar pievienotajiem maketiem. Saglabā latviešu valodu, esošās partijas, operatoru auditu, bezsaistes rindas un savietojamību. Maketu dati nekad nav reāli mērījumi. Tukšs mērījums paliek tukšs; plānotā fermentācijas temperatūra, prognoze un teorētiskais CO₂ ir atsevišķi no faktiskajiem mērījumiem. Analīzes dzeltenā līkne savieno tikai konkrētās partijas ievadītos mērījumus, nekad neģenerējot starppunktus.

Nemainīt CO₂ fizikas aprēķinus, 2 bar konfigurētos ekspluatācijas griestus, zemāka iekārtas/PRV/spundes limita prioritāti, dzesēšanas masas bilanci vai vēsturiskos tilpuma/zudumu aprēķinus. Apjomu skatā rādīt tikai partijas nominālo tilpumu un faktiski ievadīto centrifūgas bruto skaitītāja litru daudzumu. Tvertņu QR funkciju neieviest. Nepievienot foto glabāšanu, sensorus, jaunas lomas/reģistrācijas sistēmu, ārēju ziņojumapmaiņu vai ārēju rezerves kopiju glabāšanu.

Pievieno vienību un E2E testus atlasītajai funkcijai. Palaid npm run test:e2e && npm test && npm run build; novērs kļūdas un atkārto visu ķēdi. Pārbaudi sākuma JS chunk izmēru, git diff un git status. Neveic produkcijas migrācijas vai izvietošanu un neievadi sintētiskus datus lietotāja produkcijas partijās. Beigās atsevišķi uzskaiti lokāli pārbaudīto un ārējā vidē vēl nepārbaudīto.
```
