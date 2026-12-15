-- Схема базы FlexPass (PostgreSQL 14+). Создаётся командой: python backend/manage.py init-db
-- Поле source / is_synthetic в каждой таблице с данными говорит, откуда они:
--   verified  — проверено по открытому источнику (ссылка рядом);
--   estimated — оценка команды с допущениями;
--   synthetic — смоделировано (демо), не реальные данные.

CREATE TABLE IF NOT EXISTS meta (
    key   text PRIMARY KEY,
    value text NOT NULL
);

-- Залы, в которых можно бронировать. Сейчас это 8 выдуманных демо-залов (gyms.json);
-- реальные залы появляются здесь только после письменного согласия на пилот.
CREATE TABLE IF NOT EXISTS gyms (
    id                text PRIMARY KEY,
    name              text NOT NULL,
    district          text NOT NULL,
    class             text NOT NULL CHECK (class IN ('standard', 'advanced', 'premium')),
    type              text NOT NULL,
    capacity          integer NOT NULL CHECK (capacity > 0),
    monthly_som       integer,
    price_min         integer NOT NULL CHECK (price_min > 0),
    price_max         integer NOT NULL CHECK (price_max >= price_min),
    max_our_per_hour  integer NOT NULL CHECK (max_our_per_hour >= 0),
    closed_hours      integer[] NOT NULL DEFAULT '{}',
    default_price_min integer NOT NULL,
    default_price_max integer NOT NULL,
    default_max_our   integer NOT NULL,
    open_hour         integer NOT NULL DEFAULT 7,
    close_hour        integer NOT NULL DEFAULT 22,
    is_demo           boolean NOT NULL DEFAULT true,
    source            text NOT NULL DEFAULT 'synthetic',
    access_code_salt  text NOT NULL,
    access_code_hash  text NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now()
);

-- Реальные спортзалы Бишкека для карты: названия и адреса из OpenStreetMap (ODbL).
-- Цифр (загрузки, цен) у них нет: эти залы не наши партнёры.
CREATE TABLE IF NOT EXISTS real_gyms (
    osm_id     text PRIMARY KEY,
    name       text NOT NULL,
    has_name   boolean NOT NULL DEFAULT true,
    kind       text,
    address    text,
    website    text,
    lat        double precision NOT NULL,
    lon        double precision NOT NULL,
    connected  boolean NOT NULL DEFAULT false,
    source     text NOT NULL DEFAULT 'verified',
    source_ref text NOT NULL DEFAULT 'OpenStreetMap',
    fetched_at date
);

-- Прогноз загрузки от модели (model/train.py → public/data/forecast.json)
CREATE TABLE IF NOT EXISTS forecasts (
    gym_id      text NOT NULL REFERENCES gyms (id) ON DELETE CASCADE,
    day         date NOT NULL,
    hour        integer NOT NULL,
    load_pred   real NOT NULL,
    load_actual real,
    PRIMARY KEY (gym_id, day, hour)
);

-- История посещаемости по часам (синтетика генератора model/generate_synthetic.py)
CREATE TABLE IF NOT EXISTS attendance_hourly (
    gym_id text NOT NULL REFERENCES gyms (id) ON DELETE CASCADE,
    ts     timestamp NOT NULL,
    people integer NOT NULL,
    load   real NOT NULL,
    source text NOT NULL DEFAULT 'synthetic',
    PRIMARY KEY (gym_id, ts)
);

-- Клиенты: без имён и телефонов, только анонимный токен в браузере
CREATE TABLE IF NOT EXISTS clients (
    id         uuid PRIMARY KEY,
    token_hash text NOT NULL UNIQUE,
    balance    integer NOT NULL,
    tariff     text NOT NULL DEFAULT 'none',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS balance_tx (
    id           bigserial PRIMARY KEY,
    client_id    uuid NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
    amount       integer NOT NULL,
    kind         text NOT NULL CHECK (kind IN ('start', 'topup', 'tariff', 'booking', 'refund', 'no_show_refund')),
    booking_code text,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bookings (
    code          text PRIMARY KEY,
    gym_id        text NOT NULL REFERENCES gyms (id) ON DELETE CASCADE,
    client_id     uuid REFERENCES clients (id) ON DELETE SET NULL,
    day           date NOT NULL,
    hour          integer NOT NULL,
    price         integer NOT NULL CHECK (price > 0),
    status        text NOT NULL CHECK (status IN ('pending', 'arrived', 'cancelled', 'late_cancel', 'no_show')),
    refund        integer NOT NULL DEFAULT 0,
    created_at    timestamptz NOT NULL DEFAULT now(),
    checked_in_at timestamptz,
    cancelled_at  timestamptz,
    settled_at    timestamptz,
    is_synthetic  boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS bookings_slot ON bookings (gym_id, day, hour);
CREATE INDEX IF NOT EXISTS bookings_client ON bookings (client_id);
CREATE INDEX IF NOT EXISTS bookings_pending ON bookings (status, day) WHERE status = 'pending';

-- «Сейчас в зале N» от администратора
CREATE TABLE IF NOT EXISTS people_now (
    gym_id     text PRIMARY KEY REFERENCES gyms (id) ON DELETE CASCADE,
    n          integer NOT NULL CHECK (n >= 0),
    updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash text PRIMARY KEY,
    gym_id     text NOT NULL REFERENCES gyms (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS login_failures (
    id     bigserial PRIMARY KEY,
    gym_id text NOT NULL,
    at     timestamptz NOT NULL DEFAULT now()
);

-- Выплаты залам раз в неделю (пн–вс). Закрытые недели — здесь, текущая считается на лету.
CREATE TABLE IF NOT EXISTS payouts (
    gym_id       text NOT NULL REFERENCES gyms (id) ON DELETE CASCADE,
    week_start   date NOT NULL,
    visits       integer NOT NULL,
    gross        integer NOT NULL,
    kept         integer NOT NULL,
    gym_share    integer NOT NULL,
    commission   integer NOT NULL,
    status       text NOT NULL CHECK (status IN ('paid', 'pending')),
    paid_at      date,
    is_synthetic boolean NOT NULL DEFAULT false,
    PRIMARY KEY (gym_id, week_start)
);

-- Рынок для инвесторов: каждая цифра помечена verified / estimated / synthetic
CREATE TABLE IF NOT EXISTS market_metrics (
    key        text PRIMARY KEY,
    section    text NOT NULL,
    label      text NOT NULL,
    value      double precision,
    value_text text,
    unit       text,
    kind       text NOT NULL CHECK (kind IN ('verified', 'estimated', 'synthetic')),
    source     text,
    source_url text,
    as_of      date,
    note       text,
    sort       integer NOT NULL DEFAULT 0
);
