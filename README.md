# 3D-AIRTWIN · C-101

**توأم رقمي تجريبي لضاغط هواء طرد مركزي بمحرك كهربائي، دون توربينات.** واجهة فرنسية و[توثيق معماري بالعربية](docs/ARCHITECTURE.md) يشمل مسار البيانات، المعادلات، الوحدات، العتبات وحدود الاستخدام.

![Vue du groupe moteur et compresseur avec le corps en surbrillance](docs/C101.jpg)

## التشغيل على Windows

ثبّت Python 3.10 أو أحدث. حمّل المشروع من **Code → Download ZIP** وفكّ الضغط. افتح الطرفية داخل المجلد الذي يحتوي على app.py ثم نفّذ الأمر التالي.

```powershell
py app.py
```

افتح [لوحة المراقبة](http://127.0.0.1:8080) في متصفح حديث. لا تحتاج إلى تثبيت مكتبات أو إلى اتصال بالإنترنت بعد تنزيل المشروع. لإيقاف الخادم اضغط Ctrl+C. إذا كان المنفذ مشغولًا استخدم `py app.py --port 8081` وافتح العنوان الذي يظهر في الطرفية.

## Démonstration

AirTwin rejoue des mesures horaires et estime la perte de rendement par rapport à une courbe de référence au même débit. Le moteur de calcul Python, les tendances et la maquette WebGL utilisent la même heure simulée. Les décisions restent locales et ne commandent aucun équipement.

```bash
git clone https://github.com/ymesbah-blip/3D-AIRTWIN.git
cd 3D-AIRTWIN
python3 app.py
```

1. Au démarrage, le scénario **Perte de rendement** est en pause à H122. Le rendement estimé est de 73,1 %, contre 80,4 % de référence. La surpuissance estimée est de 23,7 kW.
2. Glissez sur le modèle pour le faire pivoter. Les boutons +, − et ↺ règlent la vue. Les repères affichent la puissance, les conditions d'entrée ou les conditions de sortie. Sans WebGL, les boutons et les mesures restent disponibles.
3. Revenez à H90. La projection indique environ 18 h avant le seuil si la pente persiste. Lancez la lecture ou cliquez sur **1ʳᵉ alerte**. La lecture se met en pause à H108.
4. Saisissez des initiales et approuvez ou rejetez la proposition. Consultez le **Journal** puis rechargez la page. Un épisode ne peut recevoir qu'une décision.
5. Passez à **Dérive de mesure**, puis à la première alerte. L'écart de bilan augmente et les estimations disparaissent. Elles reprennent à H135.

## Données et résultats reproductibles

Chaque scénario contient 168 observations horaires, de H0 à H167. Les quatre jeux partagent le même bruit pseudo-aléatoire (graine 41) pour isoler les perturbations.

| Fichier | Perturbation injectée | Première revue |
|---|---|---|
| [normal.csv](data/normal.csv) | Variations de charge, de température et bruit | Aucune |
| [drift.csv](data/drift.csv) | Perte progressive de 0,075 point/h après H24 | H108 |
| [vibration.csv](data/vibration.csv) | Hausse de 0,06 mm/s par heure après H52 | H101 |
| [bias.csv](data/bias.csv) | Décalage de +14 °C à la sortie de H70 à H134 | H70 |

Sur drift.csv, l'erreur quadratique moyenne en racine (RMSE) de la perte passe de **0,462 à 0,241 point** après filtrage. La perte injectée atteint 6 points à H104, soit **4 h avant** la première revue. Le générateur et l'estimateur partagent les mêmes hypothèses. Ces résultats mesurent le comportement de la simulation, sans validation terrain.

## Fichiers et commandes

| Fichier | Rôle |
|---|---|
| [twin.py](twin.py) | Génération, validation, bilan, Kalman, projection et règles |
| [app.py](app.py) | Serveur local, API JSON et journal SQLite |
| [web](web) | Interface, graphiques Canvas et géométrie WebGL sans CDN |
| [data/truth.csv](data/truth.csv) | Vérité simulée réservée aux tests |
| [tests](tests) | Tests du modèle et de l'API |
| [check_browser.py](check_browser.py) | Test Chromium facultatif |
| [Feuille de route](docs/ROADMAP.md) | Étapes proposées pour un pilote industriel |

```bash
python -m unittest discover -s tests -v
python app.py --csv local/mesures.csv --db local/essai.sqlite
```

Créez le dossier local et votre fichier avant la deuxième commande. Utilisez les colonnes de normal.csv et des heures consécutives à partir de zéro. La commande `python twin.py` régénère et remplace les cinq CSV de démonstration. Le journal par défaut est journal.sqlite. Pour une nouvelle démonstration sans toucher au journal précédent, utilisez `--db autre.sqlite`.

### Test navigateur facultatif

```bash
python -m pip install playwright==1.56.0
python -m playwright install chromium
python check_browser.py
```

Le test démarre un serveur sur un port libre avec un journal temporaire. Il vérifie le rendu WebGL, les décisions, le rechargement et la lecture sur petit écran.

**Périmètre** · Démonstrateur local sur air sec à vitesse fixe. Seuils illustratifs. Aucun raccordement industriel, aucune authentification et aucun diagnostic automatique de cause. Conservez les mesures privées dans local/ et vérifiez les fichiers avant tout partage.
