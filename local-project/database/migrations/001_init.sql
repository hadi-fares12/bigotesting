-- BIGO LIVE Real Management Platform Database Schema
-- Migration: 001_init.sql

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(100) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(50) DEFAULT 'OPERATOR',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bigo_accounts (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    bigo_id VARCHAR(100) UNIQUE NOT NULL,
    display_name VARCHAR(150),
    avatar_url VARCHAR(500),
    connection_status VARCHAR(50) NOT NULL DEFAULT 'NOT CONFIGURED', -- CONNECTED, AUTHORIZATION REQUIRED, NOT CONFIGURED, UNAVAILABLE, ERROR
    auth_token_encrypted TEXT,
    refresh_token_encrypted TEXT,
    token_expires_at TIMESTAMP WITH TIME ZONE,
    last_verified_at TIMESTAMP WITH TIME ZONE,
    permissions JSONB DEFAULT '["VIEW_ROOMS", "VIEW_DROPS"]',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS live_rooms (
    id SERIAL PRIMARY KEY,
    room_id BIGINT UNIQUE NOT NULL,
    anchor_uid BIGINT NOT NULL,
    title VARCHAR(255),
    topic VARCHAR(255),
    connection_status VARCHAR(50) NOT NULL DEFAULT 'NOT CONFIGURED', -- CONNECTED, AUTHORIZATION REQUIRED, NOT CONFIGURED, UNAVAILABLE, ERROR
    viewer_count INT DEFAULT 0,
    is_live BOOLEAN DEFAULT TRUE,
    last_event_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS treasure_boxes (
    id SERIAL PRIMARY KEY,
    act_id VARCHAR(100) UNIQUE NOT NULL,
    room_id BIGINT REFERENCES live_rooms(room_id) ON DELETE CASCADE,
    sponsor_uid BIGINT NOT NULL,
    prize_type INT NOT NULL, -- 1: Diamonds, 2: Beans/Coins, 3: Custom Gift
    prize_num INT NOT NULL,
    prize_person_num INT NOT NULL,
    cond_type INT NOT NULL, -- 0: Free, 1: Fans, 2: Gift, 3: Share, 4: Comment
    draw_countdown INT NOT NULL,
    meet_cond_people_num INT DEFAULT 0,
    status VARCHAR(50) NOT NULL DEFAULT 'ACTIVE', -- ACTIVE, DRAWN, EXPIRED, CLAIMED
    winner_count INT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    draw_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS reward_history (
    id SERIAL PRIMARY KEY,
    account_id VARCHAR(100), -- Account identifier
    bigo_account_id INT REFERENCES bigo_accounts(id) ON DELETE CASCADE,
    bigo_id VARCHAR(100) NOT NULL, -- BIGO user identifier
    room_id BIGINT NOT NULL, -- Room identifier
    act_id VARCHAR(100) REFERENCES treasure_boxes(act_id) ON DELETE CASCADE, -- Lottery identifier
    event_id VARCHAR(120), -- Event identifier
    currency VARCHAR(30) NOT NULL DEFAULT 'DIAMONDS', -- Currency (DIAMONDS, BEANS)
    prize_type INT NOT NULL,
    prize_amount INT NOT NULL,
    announced_prize INT NOT NULL DEFAULT 0, -- Announced prize
    confirmed_reward INT NOT NULL DEFAULT 0, -- Confirmed reward
    participation_status VARCHAR(50) NOT NULL DEFAULT 'DETECTED', -- DETECTED, ELIGIBILITY UNKNOWN, ELIGIBLE, INELIGIBLE, USER NAVIGATED, PARTICIPATION CONFIRMED, RESULT PENDING, REWARD CONFIRMED, NO REWARD, EXPIRED, AUTHORIZATION REQUIRED
    confirmation_status VARCHAR(50) NOT NULL DEFAULT 'NOT_VERIFIED', -- CONFIRMED, PENDING, REJECTED, NO_REWARD, NOT_VERIFIED
    is_confirmed BOOLEAN DEFAULT FALSE,
    confirmation_source VARCHAR(100), -- AUTHORITATIVE_PUSH, MANUAL_AUDIT, PENDING
    transaction_ref VARCHAR(150), -- Upstream transaction reference
    verification_time TIMESTAMP WITH TIME ZONE, -- Verification time
    data_source VARCHAR(255), -- Data source
    recorded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS wallet_balances (
    id SERIAL PRIMARY KEY,
    bigo_account_id INT UNIQUE REFERENCES bigo_accounts(id) ON DELETE CASCADE,
    currency VARCHAR(50) NOT NULL DEFAULT 'DIAMONDS',
    balance BIGINT NOT NULL DEFAULT 0,
    verification_status VARCHAR(50) NOT NULL DEFAULT 'AUTHORIZATION REQUIRED', -- CONNECTED, AUTHORIZATION REQUIRED, UNAVAILABLE
    last_verified_at TIMESTAMP WITH TIME ZONE,
    verification_source VARCHAR(100),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS greedy_game_rounds (
    id SERIAL PRIMARY KEY,
    round_id BIGINT UNIQUE NOT NULL,
    state VARCHAR(50) NOT NULL DEFAULT 'BETTING', -- BETTING, LOCKED, SPINNING, SETTLED
    start_time TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    betting_close_time TIMESTAMP WITH TIME ZONE,
    settlement_time TIMESTAMP WITH TIME ZONE,
    winning_index INT,
    winning_label VARCHAR(100),
    multiplier INT,
    total_bets_count INT DEFAULT 0,
    total_staked_amount BIGINT DEFAULT 0,
    settlement_status VARCHAR(50) DEFAULT 'PENDING'
);

CREATE TABLE IF NOT EXISTS system_logs (
    id SERIAL PRIMARY KEY,
    level VARCHAR(20) NOT NULL DEFAULT 'INFO',
    category VARCHAR(50) NOT NULL,
    message TEXT NOT NULL,
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
