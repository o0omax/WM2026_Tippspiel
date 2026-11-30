-- Hardcodierte Sonderwetten-Quoten (Bet365, Stand vor Turnierstart 2026).
-- Wiederholbar. Team-Keys = englische DB-Namen; Stage-Keys group/r32/r16/qf/sf/final/winner.
-- Turniersieger kommt separat automatisch (import-specials-winner). Golden Ball fehlt noch.

-- 1) Halbfinale erreichen (semifinalists) – 24 gelistete Teams, Rest ohne Quote.
update public.special_bets set frozen = true, odds = '{
  "Spain":2.25,"France":2.50,"England":2.75,"Argentina":3.25,"Brazil":3.25,
  "Portugal":3.50,"Germany":3.75,"Netherlands":4.75,"Norway":5.00,"Belgium":6.50,
  "Colombia":7.00,"United States":10.00,"Morocco":10.00,"Uruguay":10.00,"Japan":10.00,
  "Switzerland":10.00,"Turkey":11.00,"Mexico":12.00,"Croatia":12.00,"Ecuador":15.00,
  "Canada":17.00,"Senegal":21.00,"Austria":21.00,"Paraguay":21.00
}'::jsonb
where type = 'semifinalists';

-- 2) Gruppensieger A–L.
update public.special_bets set frozen=true, odds='{"Mexico":1.80,"South Korea":4.00,"Czech Republic":4.33,"South Africa":13.00}'::jsonb where type='group_winner' and title='Gruppensieger A';
update public.special_bets set frozen=true, odds='{"Switzerland":1.69,"Canada":3.25,"Bosnia and Herzegovina":5.00,"Qatar":34.00}'::jsonb where type='group_winner' and title='Gruppensieger B';
update public.special_bets set frozen=true, odds='{"Brazil":1.17,"Morocco":6.00,"Scotland":13.00,"Haiti":101.00}'::jsonb where type='group_winner' and title='Gruppensieger C';
update public.special_bets set frozen=true, odds='{"United States":2.37,"Turkey":2.75,"Paraguay":4.75,"Australia":8.00}'::jsonb where type='group_winner' and title='Gruppensieger D';
update public.special_bets set frozen=true, odds='{"Germany":1.25,"Ecuador":5.00,"Ivory Coast":8.00,"Curaçao":101.00}'::jsonb where type='group_winner' and title='Gruppensieger E';
update public.special_bets set frozen=true, odds='{"Netherlands":1.69,"Japan":4.00,"Sweden":5.50,"Tunisia":8.00}'::jsonb where type='group_winner' and title='Gruppensieger F';
update public.special_bets set frozen=true, odds='{"Belgium":1.33,"Egypt":5.00,"Iran":7.00,"New Zealand":26.00}'::jsonb where type='group_winner' and title='Gruppensieger G';
update public.special_bets set frozen=true, odds='{"Spain":1.17,"Uruguay":5.00,"Saudi Arabia":21.00,"Cape Verde":41.00}'::jsonb where type='group_winner' and title='Gruppensieger H';
update public.special_bets set frozen=true, odds='{"France":1.37,"Norway":3.75,"Senegal":9.00,"Iraq":41.00}'::jsonb where type='group_winner' and title='Gruppensieger I';
update public.special_bets set frozen=true, odds='{"Argentina":1.30,"Austria":5.50,"Algeria":6.50,"Jordan":41.00}'::jsonb where type='group_winner' and title='Gruppensieger J';
update public.special_bets set frozen=true, odds='{"Portugal":1.41,"Colombia":3.50,"Democratic Republic of the Congo":11.00,"Uzbekistan":29.00}'::jsonb where type='group_winner' and title='Gruppensieger K';
update public.special_bets set frozen=true, odds='{"England":1.25,"Croatia":4.50,"Ghana":11.00,"Panama":51.00}'::jsonb where type='group_winner' and title='Gruppensieger L';

-- 3) Stage of Elimination (final = Zweiter Platz/Runner-up, winner = Turniersieger).
update public.special_bets set frozen=true, odds='{"group":15.00,"r32":3.50,"r16":3.25,"qf":5.50,"sf":6.00,"final":10.00,"winner":15.00}'::jsonb where type='team_progress' and title='Wie weit kommt Deutschland?';
update public.special_bets set frozen=true, odds='{"group":5.00,"r32":1.58,"r16":5.00,"qf":11.00,"sf":29.00,"final":67.00,"winner":151.00}'::jsonb where type='team_progress' and title='Wie weit kommt Österreich?';

-- 4) Turniersieger: Bosnien fiktive Quote (im API-Outright nicht enthalten).
update public.special_bets
  set odds = odds || '{"Bosnia and Herzegovina":501.00}'::jsonb, frozen = true
where type = 'winner';

-- Hinweis: Die Spieler-Langzeitwetten "Top-Torschütze", "Bester Torwart"
-- (Golden Glove) und "Bester Spieler" (Golden Ball) wurden bewusst entfernt
-- (siehe Migration 0028) und werden hier NICHT mehr geseedet.
