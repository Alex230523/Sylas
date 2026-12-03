-- Lot 04 · Finances (docs/cahier-des-charges/finances.md, src/domains/finances, ADR 0026 et 0027).
--
-- Actual Budget (sur le NAS, profil Docker « finances ») tient les budgets :
-- comptes, catégories, montants budgétés, règles, synchro bancaire (Enable
-- Banking). SYLAS en garde une COPIE pour relier les transactions au reste
-- (tâches, remboursements d'une ASBL, documents), les montrer au cockpit et
-- proposer leur catégorie. Il n'écrit dans Actual qu'une seule chose : la
-- catégorie d'une transaction, par la boîte d'envoi ci-dessous.
--
-- Un budget d'Actual = un connecteur (kind actual-budget) = un contexte
-- (perso, tigerstorm, pret). Montants en centimes, comme dans Actual.

-- État d'un budget suivi (la configuration vit dans connectors : adresse,
-- identifiant de synchronisation, mot de passe chiffré).
CREATE TABLE finance_budgets (
  connector_id text PRIMARY KEY REFERENCES connectors (id) ON DELETE CASCADE,
  -- Dernière synchro bancaire DEMANDÉE à Actual, réussie ou non : on ne redemande pas avant l'intervalle.
  bank_sync_requested_at timestamptz,
  -- Raison de son dernier échec (message d'Actual raccourci), null si elle a réussi.
  bank_sync_error text CHECK (bank_sync_error IS NULL OR length(bank_sync_error) <= 300),
  -- Version du serveur d'Actual vue à la dernière synchro (doit être celle de l'API de SYLAS).
  server_version text CHECK (server_version IS NULL OR length(server_version) <= 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER finance_budgets_updated_at BEFORE UPDATE ON finance_budgets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Comptes d'un budget (courant, épargne, carte… ; « hors budget » pour le patrimoine).
CREATE TABLE finance_accounts (
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  -- Identifiant du compte dans Actual.
  remote_id text NOT NULL CHECK (length(remote_id) BETWEEN 1 AND 100),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  off_budget boolean NOT NULL DEFAULT false,
  closed boolean NOT NULL DEFAULT false,
  balance_cents bigint NOT NULL DEFAULT 0,
  -- Synchro bancaire réglée dans Actual (enablebanking, simplefin…) ; null = saisie à la main ou import de fichiers.
  bank_sync_source text CHECK (bank_sync_source IS NULL OR length(bank_sync_source) <= 40),
  bank_sync_status text CHECK (bank_sync_status IS NULL OR length(bank_sync_status) <= 40),
  last_bank_sync_at timestamptz,
  -- Consentement donné à la banque : Actual ne dit pas quand il expire, Alex note la date (Réglages › Finances).
  consent_given_on date,
  consent_days integer NOT NULL DEFAULT 90 CHECK (consent_days BETWEEN 1 AND 730),
  -- Expiration déjà rappelée (une seule tâche par consentement).
  consent_reminded_for date,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connector_id, remote_id)
);
CREATE TRIGGER finance_accounts_updated_at BEFORE UPDATE ON finance_accounts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Catégories d'un budget, avec leur groupe (« Quotidien › Courses »).
CREATE TABLE finance_categories (
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  remote_id text NOT NULL CHECK (length(remote_id) BETWEEN 1 AND 100),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  group_name text NOT NULL CHECK (length(group_name) BETWEEN 1 AND 200),
  is_income boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  PRIMARY KEY (connector_id, remote_id)
);

-- Transactions : une ligne par ligne CATÉGORISABLE d'Actual (une transaction
-- simple, ou chaque part d'une transaction ventilée ; la ligne mère d'une
-- ventilation n'est pas copiée : ses parts portent sa date et son bénéficiaire).
-- Chaque transaction est un élément (kind transaction) : recherche ⌘K, liens.
CREATE TABLE finance_transactions (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  remote_id text NOT NULL CHECK (length(remote_id) BETWEEN 1 AND 100),
  account_remote_id text NOT NULL,
  -- Part d'une ventilation : identifiant de la ligne mère dans Actual.
  parent_remote_id text,
  booked_on date NOT NULL,
  amount_cents bigint NOT NULL,
  -- Bénéficiaire (nom choisi dans Actual), et libellé tel que la banque l'envoie.
  payee text CHECK (payee IS NULL OR length(payee) <= 500),
  imported_payee text CHECK (imported_payee IS NULL OR length(imported_payee) <= 500),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  category_remote_id text,
  -- Virement entre deux comptes du budget : pas de catégorie à proposer.
  transfer boolean NOT NULL DEFAULT false,
  starting_balance boolean NOT NULL DEFAULT false,
  cleared boolean NOT NULL DEFAULT true,
  reconciled boolean NOT NULL DEFAULT false,
  -- Empreinte des champs lus : une transaction inchangée n'est pas réécrite à chaque synchro.
  fingerprint text NOT NULL,

  -- Classement (ADR 0027). Qui a posé la catégorie actuelle : Actual (Alex
  -- dans Actual, ou une règle d'Actual), Claude (seul, quand il est sûr) ou
  -- Alex dans SYLAS.
  category_source text CHECK (category_source IN ('actual', 'claude', 'alex')),
  -- Proposition de Claude : NULL tant qu'il n'est pas passé ; proposée à
  -- Alex, appliquée seule, acceptée, écartée, ou sans proposition (Claude ne
  -- sait pas, ou trois appels ratés : la transaction reste à classer à la main).
  suggestion_status text CHECK (suggestion_status IN ('proposed', 'applied', 'accepted', 'rejected', 'failed')),
  suggested_category_remote_id text,
  suggestion_confidence numeric(4, 3) CHECK (suggestion_confidence IS NULL OR suggestion_confidence BETWEEN 0 AND 1),
  suggested_at timestamptz,
  -- Appels à Claude ratés pour cette transaction (réseau, réponse inutilisable) :
  -- après trois, elle reste à classer à la main ; entre deux, une pause.
  classify_attempts smallint NOT NULL DEFAULT 0 CHECK (classify_attempts BETWEEN 0 AND 10),
  classify_next_at timestamptz,

  -- Avance faite pour une ASBL ou une société (contexte) : SYLAS crée la tâche de remboursement.
  advance_context_id text REFERENCES contexts (id) ON UPDATE CASCADE,
  advance_task_id uuid REFERENCES items (id) ON DELETE SET NULL,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connector_id, remote_id),
  CHECK ((suggestion_status IS NULL) = (suggested_at IS NULL))
);
CREATE TRIGGER finance_transactions_updated_at BEFORE UPDATE ON finance_transactions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX finance_transactions_booked ON finance_transactions (booked_on DESC);
CREATE INDEX finance_transactions_connector ON finance_transactions (connector_id, account_remote_id, booked_on DESC);
-- Ce qui attend un classement : sans catégorie, ni virement, ni solde d'ouverture.
CREATE INDEX finance_transactions_uncategorized ON finance_transactions (connector_id, booked_on DESC)
  WHERE category_remote_id IS NULL AND NOT transfer AND NOT starting_balance;

-- Catégories changées dans SYLAS (Alex, ou Claude quand il est sûr), à écrire
-- dans Actual. `expected_category` : la catégorie que SYLAS croyait voir chez
-- Actual ; si Alex l'a changée dans Actual entre-temps, Actual gagne (conflit).
CREATE TABLE finance_category_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transaction_item_id uuid NOT NULL REFERENCES finance_transactions (item_id) ON DELETE CASCADE,
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  remote_id text NOT NULL,
  expected_category text,
  category_remote_id text,
  reason text NOT NULL CHECK (reason IN ('alex', 'claude', 'undo')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'conflict', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 500),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at timestamptz
);
-- Une seule écriture en attente par transaction : la dernière décision remplace la précédente.
CREATE UNIQUE INDEX finance_category_outbox_pending ON finance_category_outbox (transaction_item_id) WHERE status = 'pending';
CREATE INDEX finance_category_outbox_due ON finance_category_outbox (connector_id, next_attempt_at) WHERE status = 'pending';

-- Budget du mois par catégorie, lu dans Actual (mois en cours et précédent) :
-- écarts au budget du cockpit et de la revue mensuelle.
CREATE TABLE finance_budget_months (
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  -- Premier jour du mois.
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  category_remote_id text NOT NULL,
  budgeted_cents bigint NOT NULL DEFAULT 0,
  spent_cents bigint NOT NULL DEFAULT 0,
  balance_cents bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connector_id, month, category_remote_id)
);

-- Réglages des finances : une seule ligne.
CREATE TABLE finance_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- Classement par Claude (ADR 0027) : `ai_classify` coupe tout appel ;
  -- `auto_classify` le laisse appliquer seul quand il est sûr (choix d'Alex,
  -- lot 4), c'est-à-dire confiance au moins égale au seuil ET montant au plus
  -- égal au plafond ; sinon il propose.
  ai_classify boolean NOT NULL DEFAULT true,
  auto_classify boolean NOT NULL DEFAULT true,
  auto_min_confidence numeric(4, 3) NOT NULL DEFAULT 0.9 CHECK (auto_min_confidence BETWEEN 0.5 AND 1),
  auto_max_amount_cents bigint NOT NULL DEFAULT 50000 CHECK (auto_max_amount_cents BETWEEN 0 AND 100000000),
  -- Synchro bancaire demandée à Actual toutes les N heures (0 : jamais, Alex la lance dans Actual).
  -- 8 h par défaut : trois accès par jour, sous la limite de quatre des banques (PSD2).
  bank_sync_hours integer NOT NULL DEFAULT 8 CHECK (bank_sync_hours BETWEEN 0 AND 48),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO finance_settings DEFAULT VALUES;
CREATE TRIGGER finance_settings_updated_at BEFORE UPDATE ON finance_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
