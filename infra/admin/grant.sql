-- Ajoute des jetons à un profil glsc.fr, avec une vraie écriture au grand livre (compte bonus → joueur) :
-- l'audit reste cohérent et le joueur voit « Cadeau de la maison » dans son historique.
-- Variables psql : name (nom affiché du profil), amount (jetons, entier > 0).
-- Lancé par : deploy.sh grant "<nom>" <jetons>
\set ON_ERROR_STOP on
SELECT set_config('casino.grant_name', :'name', false), set_config('casino.grant_amount', :'amount', false) \gset
BEGIN;
DO $grant$
DECLARE
  who text := current_setting('casino.grant_name');
  amt bigint := current_setting('casino.grant_amount')::bigint;
  n int; uid uuid; acc bigint; bon bigint; tx bigint; b_acc bigint; b_bon bigint;
BEGIN
  IF amt <= 0 OR amt > 10000000 THEN RAISE EXCEPTION 'montant invalide : % (1 à 10 000 000)', amt; END IF;
  SELECT count(*) INTO n FROM users WHERE kind = 'profile' AND display_name = who;
  IF n = 0 THEN RAISE EXCEPTION 'aucun profil « % » (le nom affiché exact, majuscules comprises)', who; END IF;
  IF n > 1 THEN RAISE EXCEPTION '% profils s''appellent « % » : impossible de choisir', n, who; END IF;
  SELECT id INTO uid FROM users WHERE kind = 'profile' AND display_name = who;
  SELECT id INTO acc FROM ledger_accounts WHERE user_id = uid AND kind = 'player' AND closed_at IS NULL;
  IF acc IS NULL THEN RAISE EXCEPTION '« % » n''a pas encore de portefeuille : ouvre le casino une fois avec ce profil', who; END IF;
  SELECT id INTO bon FROM ledger_accounts WHERE kind = 'bonus' AND ref = 'bonus';
  -- Verrous dans l'ordre des identifiants, comme le serveur : pas d'interblocage avec une partie en cours.
  PERFORM 1 FROM ledger_accounts WHERE id IN (acc, bon) ORDER BY id FOR UPDATE;
  INSERT INTO ledger_tx (idem_key, kind, meta)
    VALUES ('gift:' || gen_random_uuid(), 'gift', jsonb_build_object('by', 'admin'))
    RETURNING id INTO tx;
  UPDATE ledger_accounts SET balance = balance - amt WHERE id = bon RETURNING balance INTO b_bon;
  UPDATE ledger_accounts SET balance = balance + amt WHERE id = acc RETURNING balance INTO b_acc;
  INSERT INTO ledger_entries (tx_id, account_id, amount, balance_after)
    VALUES (tx, bon, -amt, b_bon), (tx, acc, amt, b_acc);
  RAISE NOTICE '+% jetons pour « % » : nouveau solde %', amt, who, b_acc;
END
$grant$;
COMMIT;
