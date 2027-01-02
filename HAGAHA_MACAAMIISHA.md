# Sida Game Center loogu rakibo ganacsi cusub

**Xarun kasta sii Supabase Project, Vercel Project, cinwaan web iyo admin u gaar ah.** App-ku wuxuu taageeraa hal xarun iyo hal owner oo firfircoon database kasta. Haddii aad laba website ku xirto isku database, waxay wadaagayaan xogta. Beddelidda magaca xarunta ma kala saarto xogta.

| Waxa la kala saarayo | Ganacsiga A | Ganacsiga B |
| --- | --- | --- |
| Supabase | gc-hodan | gc-daljir |
| Vercel | hodan-games | daljir-games |
| Admin | Email-ka milkiilaha Hodan | Email-ka milkiilaha Daljir |
| Shaqaalaha, biilasha, daymaha iyo warbixinnada | Hodan keliya | Daljir keliya |

Magacyadani waa tusaalooyin. Uma baahnid inaad tirtirto xogta xarun hore marka aad mid cusub iibiso.

## 1. Dooro sida aad code-ka u qaybinayso

- **Haddii aad adigu maamulayso dhammaan xarumaha**, GitHub repo isku mid ah ayaad Vercel marar badan uga samayn kartaa projects magacyo kala duwan leh. Hubi in project walba uu leeyahay settings u gaar ah. Haddii dhammaantood ku xiran yihiin isla production branch, hal push ayaa wada cusboonaysiin kara. Marka hore ku tijaabi nuqul gooni ah.
- **Haddii aad nuqul gaar ah wareejinayso**, fur `GameCenter-template.zip`. Samee GitHub repository cusub oo Private ah. Geli waxa ku dhex jira folder-ka, oo ay ku jiraan `.gitignore` iyo `.vercelignore`. Hubi in `package.json`, `app` iyo `server` ay ku jiraan meesha ugu sarreysa repository-ga. ZIP-ga laftiisa ha gelin. Nuqulkan waxaad u cusboonaysiin doontaa si gaar ah.
- Si aad mustaqbalka ZIP cusub uga samayso nuqulka Git ee la hubiyay, marka hore commit garee isbeddellada. Hubi `git ls-files` inaan lagu darin xog ama sir, kadib orod `git archive --format=zip -o GameCenter-template.zip HEAD`. Tani waxay nuqul ka samaysaa faylasha commit-ka ugu dambeeyay. Ha koobiyeeyn folder-ka shaqada oo dhan, `.env`, `.local`, `.vercel`, xogta browser-ka, kaydka database-ka ama furayaasha xarun kale.

Haddii aad adeegga kaliya iibinayso, sii milkiilaha link-ga iyo akoonkiisa. Haddii uu isagu maamulayo hosting-ka, ka samee mashaariicda koontadiisa ama kooxdiisa. Kala heshiis cidda bixinaysa kharashyada, cusboonaysiinta iyo kaydka xogta. Hubi [shuruudaha isticmaalka Vercel](https://vercel.com/docs/limits/fair-use-guidelines) iyo [qiimaha Supabase](https://supabase.com/pricing) ka hor intaadan qiime u goyn.

## 2. Samee database cusub

1. Gal [Supabase Dashboard](https://supabase.com/dashboard) → **New project**. Dooro magaca ganacsiga, gobolka ku habboon iyo database password gaar ah. Ku keydi password manager. Qor project reference-ka cusub si aad mar kasta u hubiso meesha aad wax ka beddelayso.
2. Gudaha **Authentication**, oggolow Email/Password. Dami [Allow new users to sign up](https://supabase.com/docs/guides/auth/general-configuration). Schema-ka `app` ha ku darin kuwa Data API u furan.
3. **Kaliya project cusub oo maran** ka fur **SQL Editor → New query**. Ka koobiyee faylasha `supabase/migrations` adigoo u kala hormarinaya lambarka ku hor qoran. Mid kasta hal mar ku dhufo **Run** oo sug inuu guulaysto. Haddii uu fashilmo joogso oo sax qaladka kahor intaadan u gudbin kan xiga. Haddii aad hayso faylka la isku daray `NEW_CENTER.sql`, hal mar orod kaas oo keliya. Labada hab ha isku darin.
4. Kala horreyntu waa `game_center`, `staging_access_checks`, `simple_sessions`, `walk_in_and_archive`, `center_operations`, `employee_email_access`, kadib `debt_guarded_customer_delete`, kadib `ps5_hourly_rental` iyo `ps5_extensions_and_doubles`. Kuwa magacyadooda ku jiraan staging iyo archive waa qayb ka mid ah taariikhda schema-ka. Midna ma soo gelinayo macluumaad xarun kale. Qor lambarka migration-ka ugu dambeeya ee la fuliyay. SQL Editor si toos ah ugama diiwaangeliyo Supabase CLI migration history.
5. Samee login database oo awooddiisu kooban tahay. Ka qaado **Connect** cinwaanka [Session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres) ee project-kan. Adeegso psql oo ku xiran database-ka cusub adigoo admin ah, tusaale ahaan amarka hoose. Ku beddel HOST iyo REF kuwa cusub. Geli database password-ka marka lagu weydiiyo.

```sh
psql "host=HOST port=5432 dbname=postgres user=postgres.REF sslmode=verify-full sslrootcert=PATH_TO_CA" -W
```

`PATH_TO_CA` waa meesha aad dhigtay certificate-ka database-ka Supabase. Marka psql kuu furmo orod saddexdan sadar. Amarka ugu dambeeya waxaa la geliyaa psql oo keliya. Samee password cusub oo u gaar ah game_web oo ku keydi password manager.

```sql
CREATE ROLE game_web LOGIN NOINHERIT;
GRANT game_api TO game_web;
\password game_web
```

## 3. Halkee ayaan admin-ka ka sameeyaa?

**Supabase-ka cusub → Authentication → Users → Add user → Create new user.** Isticmaal email milkiiluhu leeyahay iyo password ku meel gaar ah oo dheer oo gaar ah. Marka aad xaqiijiso inuu milkiiluhu leeyahay email-ka, xaqiiji akoonka. Koobiyee **User UID** ee qofkaas.

Gudaha **SQL Editor** ee isla project-ka, beddel labada qiime ee tusaalaha ah oo orod hal mar. Haddii aad isticmaasho magac leh calaamadda ' ku labanlaab gudaha SQL.

```sql
insert into app.staff (id, name, role)
select id, 'Magaca milkiilaha', 'owner'
from auth.users
where id = 'GELI-USER-UID'::uuid
  and email_confirmed_at is not null
  and not exists (select 1 from app.staff where role = 'owner' and active)
returning name, role, active;
```

Hubi inuu soo baxay **hal saf** oo leh `owner` iyo `true`. Haddii waxba soo bixi waayaan, hubi UID, email confirmation iyo in admin hore u jiro. Ha tirtirin admin kale. Sameynta Auth user oo keliya ma siiso qofka awoodda app-ka. Habka kale ee `npm run staff` waxaa lagu sharxay [README](README.md). Hal hab isticmaal.

## 4. Ku xir Vercel

Gal [Vercel](https://vercel.com/new) → **Add New → Project → Import Git Repository**. Dooro repo-ga, framework **Next.js**, root `./` iyo magac u gaar ah xarunta. Ku qor [Environment Variables](https://vercel.com/docs/environment-variables) ee project-kan, **Production** oo keliya.

| Variable | Halka laga helayo ama waxa ku jira |
| --- | --- |
| `SUPABASE_URL` | Project URL sida `https://REF.supabase.co`. Ka saar `/rest/v1/`. |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase → Settings → API Keys → Publishable key ee project-kan. |
| `DATABASE_URL` | `postgresql://game_web.REF:PASSWORD@HOST:5432/postgres`. HOST ka qaado Session pooler. Isticmaal password-ka game_web oo URL-encoded ah. |
| `DATABASE_CA` | Certificate-ka CA ee Supabase Database, oo dhan iyadoo la ilaalinayo sadarrada PEM. |
| `PIN_SECRET` | Xarun kasta u samee 64 xaraf oo hex ah. Magacii hore ayuu leeyahay. Shaqaaluhu email iyo password ayay ku galaan. |
| `APP_URL` | Cinwaanka HTTPS ee xarunta, tusaale `https://hodan-games.vercel.app`. Haddii aanad weli helin, ku dar marka aad deploy-gareyso kadibna Redeploy. |

Si aad PIN_SECRET cusub u samayso, kombiyuutarkaaga gaarka ah ka orod amarkan. Natiijada si qarsoodi ah u keydi.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Ha gelin Vercel `SUPABASE_SECRET_KEY`, `ADMIN_DATABASE_URL`, password-ka admin-ka ama `STAFF_*`. Ha isticmaalin `NEXT_PUBLIC_` xogta sirta ah. Ha siin project-ka database login-ka postgres. Ku dhufo **Deploy**. Marka aad beddesho settings-ka deegaanka samee **Redeploy**. Amarka `npm run desktop` wuxuu ku xiran yahay kombiyuutarkii hore. Xarunta cusub isticmaal link-ga Vercel.

## 5. Soo celinta password-ka iyo wareejinta

1. Supabase → **Authentication → URL Configuration**. Site URL ka dhig isla `APP_URL`. [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) ku dar cinwaanka saxda ah, tusaale `https://hodan-games.vercel.app/reset-password`. Haddii domain-ku isbeddelo cusboonaysii labada meelood.
2. Ku xir [SMTP gaar ah](https://supabase.com/docs/guides/auth/auth-smtp) si email-ka reset-ku u gaaro milkiilaha. La tijaabi isaga **Forgot password?** ka hor wareejinta. Ha u dirin password joogto ah oo qoraal furan ah.
3. Fur `/api/health` oo xaqiiji `ok: true`. Browser aan login lahayn ka hubi in `/api/dashboard` uu soo celiyo 401. Ka hubi `/api/config` in URL-ka Supabase uu yahay kan xarunta saxda ah.
4. Milkiiluhu ha galo. **Settings → Center name** ha ku qoro magaca ganacsigiisa, ha dejiyo qiimaha PS5 1v1, PS5 2v2 (5,000 SLSH), PS5 hal saac (18,000 SLSH), Pool 1v1 iyo Pool 2v2, kadib **Add station** ha ku daro kuraasta iyo miisaska.
5. **Employees → Add employee** ayuu ka abuurayaa shaqaalaha. Qof kasta magac, email iyo password gaar ah sii. Admin-ku halkaas ayuu password-ka shaqaalaha uga beddeli karaa ama uga tirtiri karaa akoonka. Shaqaaluhu ma abuurayaan owner.
6. **Customers → magaca macmiilka → Delete customer** waxaa isticmaali kara admin-ka. Dayn jirta waxaa muuqanaysa lacagta ka dhiman. Marka lacagta dhab ahaan la helo isticmaal **Pay all outstanding bills**. Marka baaqigu eber noqdo waad tirtiri kartaa. Biilasha la bixiyay iyo natiijooyinku way harayaan. Tirtiristu ma aha hab lagu baabi’iyo taariikhda lacagaha ama backups-ka.
7. Laba browser oo kala duwan ku hubi A iyo B. Magaca, stations-ka, akoonnada iyo biilasha midna yuusan uga muuqan kan kale. Xog tijaabo ah geli oo keliya nuqul tijaabo. Xaqiiji in owner-ku haysto habka soo celinta password-ka. Hubi kaydka iyo sida loo soo celin karo ka hor furitaanka.

**Marka aad cusboonaysiinayso**, hayso diiwaan u gaar ah ganacsi kasta oo ka kooban domain, project reference, nooca code-ka iyo migration-kii ugu dambeeyay. Sirta ku keydi password manager. Samee backup, tijaabi isbeddelka, kadib mari keliya migrations-ka cusub. Ha ku celin NEW_CENTER.sql database shaqaynaya.
