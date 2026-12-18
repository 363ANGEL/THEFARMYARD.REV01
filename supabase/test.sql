-- Farmyard schema tests: the assertion body. Never run on its own. bundle_tests.py wraps it as
--   begin; drop schema if exists fy cascade; <schema.sql>; <this file>; rollback;
-- so it always runs on a fresh schema inside one transaction and leaves live data untouched.
-- Runs as postgres in the Supabase SQL editor, impersonating users via request.jwt.claims.
-- Any failed assertion raises, which aborts the transaction: the SQL editor shows the error.

-- Three fake auth users and their Discord identities, so claim_profile can read provider_id.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ray@test.local', '', '{"provider":"discord"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sock@test.local', '', '{"provider":"discord"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'stranger@test.local', '', '{"provider":"discord"}', '{}', now(), now());
insert into auth.identities (user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000001', 'discord', '111', '{"sub":"111"}', now(), now(), now()),
  ('00000000-0000-0000-0000-000000000002', 'discord', '222', '{"sub":"222"}', now(), now(), now()),
  ('00000000-0000-0000-0000-000000000003', 'discord', '333', '{"sub":"333"}', now(), now(), now());

-- Leader profile is made directly (bootstrap; in prod RAY runs this one insert in the SQL editor).
insert into fy.member (league_id, nickname, avatar, user_id, role)
values (fy._league(), 'RAY', 'cock', '00000000-0000-0000-0000-000000000001', 'leader');

create or replace function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;
create or replace function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('role', 'anon', true);
$$;
create or replace function pg_temp.as_owner() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('role', 'postgres', true);
$$;

do $$
declare ray uuid; sock uuid; pants uuid; tok text; tok2 text; ev uuid; n int; i fy.iou; d text;
        cp uuid; iou1 uuid; iou2 uuid; st text; r int; spare uuid; ta text; tb text;
        tbl uuid; tbl2 uuid; pj jsonb; ev2 uuid; hr uuid; hw int; hn numeric;
begin
  select id into ray from fy.member where nickname = 'RAY';

  -- Leader creates two unclaimed members and a claim link for Sock.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  sock := fy.create_member('The Sock', 'sheep');
  pants := fy.create_member('Pants', 'pig');
  tok := fy.issue_claim_link(sock);

  -- Review focus 1: a night with an unclaimed loser still produces the IOU.
  ev := fy.record_poker_result(
    jsonb_build_array(jsonb_build_object('member_id', ray, 'buy_ins', 2),
                      jsonb_build_object('member_id', sock, 'buy_ins', 1),
                      jsonb_build_object('member_id', pants, 'buy_ins', 3)),
    ray, now(), 'first night');
  perform pg_temp.as_owner();
  select points into n from fy.v_standings where member_id = ray and type_key = 'poker';
  assert n = 6, 'winner points should be 6, got ' || n;
  select count(*) into n from fy.iou where event_id = ev;
  assert n = 2, 'two IOU rows expected';
  select owes into n from fy.v_badges where member_id = pants;
  assert n = 15, 'Pants owes 15 tk (3 buy-ins)';
  select owed into n from fy.v_badges where member_id = ray;
  assert n = 20, 'RAY owed 20 tk (4 buy-ins)';

  -- Review focus 2: bad nights write nothing.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  begin
    perform fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', ray, 'buy_ins', 1),
                                                     jsonb_build_object('member_id', sock, 'buy_ins', 1)), pants);
    raise exception 'should have failed: winner not a player';
  exception when others then
    if sqlerrm not like 'winner must be%' then raise; end if;
  end;
  begin
    perform fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', ray, 'buy_ins', 0),
                                                     jsonb_build_object('member_id', sock, 'buy_ins', 1)), ray);
    raise exception 'should have failed: zero buy-in';
  exception when others then
    if sqlerrm not like 'buy-ins must be%' then raise; end if;
  end;
  perform pg_temp.as_owner();
  select count(*) into n from fy.event; assert n = 1, 'failed nights must not create events';

  -- Review focus 3: claim link works once, then never, for anyone.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  -- Invite Door reads the name on an unused link, signed in or not; nothing else about it.
  perform pg_temp.as_anon();
  assert fy.claim_peek(tok) = 'The Sock', 'anon peeks the invite name';
  assert fy.claim_peek('nope') is null, 'unknown token peeks nothing';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  cp := fy.claim_profile(tok);
  assert cp = sock, 'Sock claims Sock';
  assert fy.claim_peek(tok) is null, 'a used link peeks nothing';
  perform pg_temp.as_owner();
  select discord_id into d from fy.member where id = sock; assert d = '222', 'Discord id from auth.identities, got ' || coalesce(d, 'null');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');  -- a stranger with the same link
  begin
    perform fy.claim_profile(tok);
    raise exception 'should have failed: second use by another account';
  exception when others then
    if sqlerrm not like 'link used%' then raise; end if;
  end;
  -- Stranger with no profile sees no member rows and no IOUs.
  select count(*) into n from fy.member; assert n = 0, 'stranger must not read members';
  select count(*) into n from fy.my_ious(); assert n = 0, 'stranger has no IOUs';
  select count(*) into n from fy.netting(); assert n = 0, 'stranger gets no netting';
  -- A second link for Pants, used by the stranger, works: that is the latecomer route.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  tok2 := fy.issue_claim_link(pants);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  cp := fy.claim_profile(tok2);
  assert cp = pants, 'stranger becomes Pants via a fresh link';

  -- Review focus 4: wrong actor on an IOU.
  perform pg_temp.as_owner();
  select * into i from fy.iou where payer_id = sock and event_id = ev;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');  -- Sock is the payer
  begin
    perform fy.iou_transition(i.id, 'confirmed');
    raise exception 'should have failed: payer cannot confirm';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  perform fy.iou_transition(i.id, 'marked_paid');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');  -- RAY is the payee
  perform fy.iou_transition(i.id, 'confirmed');
  perform pg_temp.as_owner();
  select state into i.state from fy.iou where id = i.id; assert i.state = 'confirmed';
  select owed into n from fy.v_badges where member_id = ray; assert n = 15, 'RAY now owed 15 tk (Pants only)';

  -- RLS: Sock cannot read the Pants→RAY IOU; RAY (leader) can; anon reads standings only.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  select count(*) into n from fy.iou where payer_id = pants; assert n = 0, 'Sock must not see Pants IOU';
  select count(*) into n from fy.my_ious(); assert n = 1, 'Sock sees exactly their own IOU';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  select count(*) into n from fy.iou; assert n = 2, 'leader sees all';
  perform pg_temp.as_anon();
  select count(*) into n from fy.v_standings where type_key = 'poker'; assert n = 3, 'anon reads standings';
  begin
    select count(*) into n from fy.iou;
    raise exception 'anon must not read iou';
  exception when insufficient_privilege then null; end;

  -- Review focus 5: badges switch off hides v_badges but my_ious still works.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.set_league(false, null);
  perform pg_temp.as_anon();
  select count(*) into n from fy.v_badges; assert n = 0, 'no badges when switched off';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  select count(*) into n from fy.my_ious(); assert n = 1, 'own IOUs still visible';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.set_league(true, null);

  -- Settlement closes the pair's live rows.
  perform fy.settle_pair(pants, ray);
  perform pg_temp.as_owner();
  select count(*) into n from fy.iou where state = 'settled'; assert n = 1, 'Pants row settled';

  -- Auto-confirm: back-date a marked_paid row.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  ev := fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', ray, 'buy_ins', 1),
                                                 jsonb_build_object('member_id', sock, 'buy_ins', 1)), ray);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  select id into i.id from fy.my_ious() where event_id = ev;
  perform fy.iou_transition(i.id, 'marked_paid');
  perform pg_temp.as_owner();
  update fy.iou set state_changed_at = now() - interval '15 days' where id = i.id;
  n := fy.auto_confirm_ious();
  assert n = 1, 'one row auto-confirmed, got ' || n;

  -- Claims: points claim lands as a score entry on approval.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  i.id := fy.raise_claim('{"type":"points","type_key":"poker","points":2,"note":"side pot"}');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.decide_claim(i.id, true);
  perform pg_temp.as_owner();
  select points into n from fy.v_standings where member_id = sock and type_key = 'poker';
  assert n = 2, 'Sock has 2 points from the claim';

  -- Review focus 6: voiding a night reverses it.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  select points into n from fy.v_standings where member_id = ray and type_key = 'poker';  -- before
  ev := fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', ray, 'buy_ins', 5),
                                                 jsonb_build_object('member_id', pants, 'buy_ins', 5)), pants);
  perform fy.void_event(ev, 'typo');
  perform pg_temp.as_owner();
  select points into d from fy.v_standings where member_id = ray and type_key = 'poker';
  assert d::int = n, 'RAY points back to ' || n;
  select points into d from fy.v_standings where member_id = pants and type_key = 'poker';
  assert d::int = 0, 'Pants back to 0 after void';
  select count(*) into n from fy.iou where event_id = ev and state = 'settled'; assert n = 1, 'voided night IOU closed';
  select count(*) into n from fy.event where id = ev and voided_at is not null; assert n = 1, 'event stamped voided';

  -- ===== Fix round 1 additions =====

  -- Payee path by a NON-leader: Pants (user 3, claimed) wins, Sock (user 2) loses and pays.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  ev := fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', pants, 'buy_ins', 1),
                                                 jsonb_build_object('member_id', sock, 'buy_ins', 2)), pants);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  select id into iou1 from fy.my_ious() where event_id = ev;
  perform fy.iou_transition(iou1, 'marked_paid');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');  -- Pants, the payee, not a leader
  perform fy.iou_transition(iou1, 'confirmed');
  perform pg_temp.as_owner();
  select state into st from fy.iou where id = iou1; assert st = 'confirmed', 'payee confirms, got ' || st;

  -- Dispute path: payee disputes, then the leader rules it back to open.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  ev := fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', pants, 'buy_ins', 1),
                                                 jsonb_build_object('member_id', sock, 'buy_ins', 1)), pants);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  select id into iou2 from fy.my_ious() where event_id = ev;
  perform fy.iou_transition(iou2, 'marked_paid');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform fy.iou_transition(iou2, 'disputed');
  perform pg_temp.as_owner();
  select state into st from fy.iou where id = iou2; assert st = 'disputed', 'payee disputes, got ' || st;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.iou_transition(iou2, 'open');
  perform pg_temp.as_owner();
  select state into st from fy.iou where id = iou2; assert st = 'open', 'leader rules open, got ' || st;

  -- A non-leader (Sock) cannot use any leader function.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin
    perform fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', sock, 'buy_ins', 1),
                                                     jsonb_build_object('member_id', pants, 'buy_ins', 1)), sock);
    raise exception 'should have failed: non-leader record_poker_result';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    perform fy.void_event(ev, 'nope');
    raise exception 'should have failed: non-leader void_event';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    perform fy.settle_pair(sock, pants);
    raise exception 'should have failed: non-leader settle_pair';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  cp := fy.raise_claim('{"type":"points","type_key":"poker","points":1,"note":"try"}');
  begin
    perform fy.decide_claim(cp, true);
    raise exception 'should have failed: non-leader decide_claim';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    perform fy.raise_claim('{"points":1}');
    raise exception 'should have failed: claim with no type';
  exception when others then
    if sqlerrm not like 'claim type must be%' then raise; end if;
  end;

  -- Sock cannot promote themselves (role is not in the column-level update grant).
  begin
    update fy.member set role = 'leader' where id = sock;
    raise exception 'should have failed: self-promotion';
  exception when insufficient_privilege then null; end;

  -- discord_id is hidden from members; other columns still read fine.
  begin
    select discord_id into d from fy.member limit 1;
    raise exception 'should have failed: discord_id readable';
  exception when insufficient_privilege then null; end;
  select nickname into d from fy.member where id = sock; assert d = 'The Sock', 'members can read nicknames';

  -- Anon cannot read raw scores or events; the standings view still works.
  perform pg_temp.as_anon();
  begin
    select count(*) into n from fy.score_entry;
    raise exception 'should have failed: anon reads score_entry';
  exception when insufficient_privilege then null; end;
  begin
    select count(*) into n from fy.event;
    raise exception 'should have failed: anon reads event';
  exception when insufficient_privilege then null; end;
  select count(*) into n from fy.v_standings where type_key = 'poker'; assert n = 3, 'anon still reads standings';

  -- Leader-side guards: duplicate player, unknown member for a claim link, bad settle_pair.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  select count(*) into r from fy.event;
  begin
    perform fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', ray, 'buy_ins', 1),
                                                     jsonb_build_object('member_id', ray, 'buy_ins', 1)), ray);
    raise exception 'should have failed: duplicate player';
  exception when others then
    if sqlerrm not like 'a player is listed twice%' then raise; end if;
  end;
  select count(*) into n from fy.event; assert n = r, 'duplicate-player night must not create an event';
  begin
    perform fy.issue_claim_link(gen_random_uuid());
    raise exception 'should have failed: unknown member link';
  exception when others then
    if sqlerrm not like 'unknown member%' then raise; end if;
  end;
  begin
    perform fy.settle_pair(ray, ray);
    raise exception 'should have failed: settle a member with themselves';
  exception when others then
    if sqlerrm not like 'pick two different%' then raise; end if;
  end;
  begin
    perform fy.settle_pair(pants, ray);  -- already settled earlier, nothing live left
    raise exception 'should have failed: nothing to square';
  exception when others then
    if sqlerrm not like 'nothing to square%' then raise; end if;
  end;

  -- ===== Task 18 hardening =====

  -- A player entry with no member_id or no buy_ins is rejected with its own message (not "listed twice").
  select count(*) into r from fy.event;
  begin
    perform fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', ray, 'buy_ins', 1),
                                                     jsonb_build_object('buy_ins', 1)), ray);
    raise exception 'should have failed: player without member_id';
  exception when others then
    if sqlerrm <> 'each player needs member_id and buy_ins' then raise; end if;
  end;
  begin
    perform fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', ray, 'buy_ins', 1),
                                                     jsonb_build_object('member_id', sock)), ray);
    raise exception 'should have failed: player without buy_ins';
  exception when others then
    if sqlerrm <> 'each player needs member_id and buy_ins' then raise; end if;
  end;
  select count(*) into n from fy.event; assert n = r, 'malformed-player nights must not create an event';

  -- Members cannot write tables directly, create members, or read claim tokens.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin
    insert into fy.score_entry (league_id, member_id, points, reason) values (fy._league(), sock, 99, 'result');
    raise exception 'member must not insert score_entry';
  exception when insufficient_privilege then null; end;
  begin
    update fy.iou set state = 'confirmed';
    raise exception 'member must not update iou directly';
  exception when insufficient_privilege then null; end;
  begin
    perform fy.create_member('Hacker', 'goat');
    raise exception 'member must not create members';
  exception when others then
    if sqlerrm <> 'not allowed' then raise; end if;
  end;
  begin
    select count(*) into n from fy.claim_link;
    raise exception 'claim_link must be unreadable by members';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_anon();
  begin
    select count(*) into n from fy.claim_link;
    raise exception 'claim_link must be unreadable by anon';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_owner();
  select count(*) into n from fy.member where nickname = 'Hacker'; assert n = 0, 'no Hacker member may exist';
  select count(*) into n from fy.score_entry where points = 99; assert n = 0, 'no 99-point score may exist';

  -- ===== Final fix wave =====

  -- A new claim link burns the old one. A fourth account with no profile tries both.
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'latecomer@test.local', '', '{"provider":"discord"}', '{}', now(), now());
  insert into auth.identities (user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000004', 'discord', '444', '{"sub":"444"}', now(), now(), now());
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  spare := fy.create_member('Spare', 'cow');
  ta := fy.issue_claim_link(spare);
  tb := fy.issue_claim_link(spare);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  begin
    perform fy.claim_profile(ta);
    raise exception 'should have failed: old link after a new one was issued';
  exception when others then
    if sqlerrm not like 'link used%' then raise; end if;
  end;
  cp := fy.claim_profile(tb);
  assert cp = spare, 'the newest link still works';

  -- Claims refuse zero, for points and for IOU amounts.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin
    perform fy.raise_claim('{"type":"points","type_key":"poker","points":0,"note":"nothing"}');
    raise exception 'should have failed: zero-point claim';
  exception when others then
    if sqlerrm not like '%1 to 9999%' then raise; end if;
  end;
  begin
    perform fy.raise_claim('{"type":"iou","payer_id":"00000000-0000-0000-0000-000000000002","payee_id":"00000000-0000-0000-0000-000000000003","amount":0,"note":"nothing"}');
    raise exception 'should have failed: zero-amount claim';
  exception when others then
    if sqlerrm not like '%1 to 9999%' then raise; end if;
  end;

  -- A blank or whitespace nickname is refused by the database (check_violation, 23514); real ones are trimmed.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  begin
    perform fy.create_member('   ', 'hen');
    raise exception 'should have failed: blank nickname';
  exception when check_violation then null; end;
  perform fy.create_member('  Trimmed  ', 'goat');
  perform pg_temp.as_owner();
  select count(*) into n from fy.member where nickname = 'Trimmed'; assert n = 1, 'nickname stored trimmed';

  -- ===== Poker room =====
  -- Users: 1 RAY (leader), 2 Sock, 3 Pants, 4 Spare. User 5 is a signed-in account with no profile.
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nobody@test.local', '', '{"provider":"discord"}', '{}', now(), now());
  perform pg_temp.as_owner();
  select id into sock from fy.member where nickname = 'The Sock';
  select id into pants from fy.member where nickname = 'Pants';
  select id into spare from fy.member where nickname = 'Spare';

  -- A signed-in account with no profile cannot start, read or sit.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000005');
  begin perform fy.poker_start(); raise exception 'should have failed: no profile starts a table';
  exception when others then if sqlerrm not like '%sign in first%' then raise; end if; end;
  assert fy.poker_current() is null, 'no profile reads no table';
  assert fy.poker_board() is null, 'no profile reads no board';
  assert fy.poker_debts() is null, 'no profile reads no debts';

  -- Sock starts a table; Pants cannot start a second one.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  tbl := fy.poker_start();
  pj := fy.poker_current(); assert pj->>'status' = 'starting', 'new table is starting';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  -- Pants, a second member who did not start it, gets the same starting table back (not null), by RPC and by RLS.
  pj := fy.poker_current();
  assert pj->>'id' = tbl::text and pj->>'status' = 'starting' and pj->>'started_by' = sock::text, 'second member sees the starting table';
  select count(*) into n from fy.poker_table where id = tbl; assert n = 1, 'RLS: second member reads the starting table';
  begin perform fy.poker_start(); raise exception 'should have failed: second live table';
  exception when others then if sqlerrm not like '%already open%' then raise; end if; end;
  -- Nobody sits before the link is in; only the initiator or the leader sets it; the link must be a PokerNow game.
  begin perform fy.poker_take_seat(tbl, 1, 'Pants'); raise exception 'should have failed: table not open';
  exception when others then if sqlerrm not like '%not open%' then raise; end if; end;
  begin perform fy.poker_set_link(tbl, 'https://www.pokernow.com/games/pglabc123'); raise exception 'should have failed: not initiator';
  exception when others then if sqlerrm not like '%not allowed%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin perform fy.poker_set_link(tbl, 'javascript:alert(1)'); raise exception 'should have failed: bad link';
  exception when others then if sqlerrm not like '%not a PokerNow%' then raise; end if; end;
  begin perform fy.poker_set_link(tbl, 'https://evil.example/games/abc'); raise exception 'should have failed: wrong host';
  exception when others then if sqlerrm not like '%not a PokerNow%' then raise; end if; end;
  -- Nobody holds a seat before the table is open either.
  begin perform fy.poker_hold_seat(tbl, 2); raise exception 'should have failed: hold before open';
  exception when others then if sqlerrm not like '%not open%' then raise; end if; end;
  perform fy.poker_set_link(tbl, 'https://www.pokernow.com/games/pglabc123');
  pj := fy.poker_current(); assert pj->>'status' = 'open', 'link opens the table';
  -- Opening the table seats nobody: the initiator takes a seat through the card, like every member.
  assert jsonb_array_length(pj->'seats') = 0 and jsonb_array_length(pj->'holds') = 0, 'opening the table seats nobody';
  -- Saving the same link again changes nothing: still open, same link, still nobody seated.
  perform fy.poker_set_link(tbl, 'https://www.pokernow.com/games/pglabc123');
  pj := fy.poker_current();
  assert pj->>'status' = 'open' and pj->>'pokernow_url' = 'https://www.pokernow.com/games/pglabc123'
     and jsonb_array_length(pj->'seats') = 0, 'saving the link again changes nothing';
  -- The initiator picks seat 1 (the card holds it), then takes it and gets the PokerNow link back; the hold clears.
  perform fy.poker_hold_seat(tbl, 1);
  pj := fy.poker_current(); assert jsonb_array_length(pj->'holds') = 1 and pj->'holds'->0->>'member_id' = sock::text, 'the unseated initiator can hold a seat';
  d := fy.poker_take_seat(tbl, 1, 'The Sock');
  assert d = 'https://www.pokernow.com/games/pglabc123', 'the initiator''s take_seat returns the link';
  pj := fy.poker_current();
  assert jsonb_array_length(pj->'seats') = 1 and (pj->'seats'->0->>'seat_no')::int = 1
     and pj->'seats'->0->>'member_id' = sock::text and pj->'seats'->0->>'table_name' = 'The Sock', 'the initiator is seated once they take the seat';
  assert jsonb_array_length(pj->'holds') = 0, 'taking the seat clears the initiator''s hold';

  -- Seats: one each, no double-booking, 1 to 10, name 1 to 24.
  begin perform fy.poker_take_seat(tbl, 4, 'Again'); raise exception 'should have failed: second seat';
  exception when others then if sqlerrm not like '%already have a seat%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  -- The second member, not seated and not the initiator, sees the open table, its link and Sock's seat:
  -- through poker_current (what the page reads) and through RLS on the tables (what Realtime checks before a ping).
  pj := fy.poker_current();
  assert pj->>'id' = tbl::text and pj->>'status' = 'open', 'second member sees the open table';
  assert pj->>'started_by' = sock::text, 'and it is Sock''s table, not theirs';
  assert pj->>'pokernow_url' = 'https://www.pokernow.com/games/pglabc123', 'second member gets the link';
  assert jsonb_array_length(pj->'seats') = 1 and pj->'seats'->0->>'member_id' = sock::text and (pj->'seats'->0->>'seat_no')::int = 1, 'second member sees the taken seat';
  select count(*) into n from fy.poker_table where id = tbl and status = 'open'; assert n = 1, 'RLS: second member reads the open table';
  select count(*) into n from fy.poker_seat where table_id = tbl and member_id = sock; assert n = 1, 'RLS: second member reads the seats';
  -- A signed-in account with no profile reads neither table.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000005');
  select count(*) into n from fy.poker_table; assert n = 0, 'RLS: no-profile account reads no tables';
  select count(*) into n from fy.poker_seat; assert n = 0, 'RLS: no-profile account reads no seats';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  begin perform fy.poker_take_seat(tbl, 1, 'Pants'); raise exception 'should have failed: seat taken';
  exception when others then if sqlerrm not like '%seat is taken%' then raise; end if; end;
  begin perform fy.poker_take_seat(tbl, 11, 'Pants'); raise exception 'should have failed: seat 11';
  exception when others then if sqlerrm not like '%1 to 10%' then raise; end if; end;
  begin perform fy.poker_take_seat(tbl, 5, '   '); raise exception 'should have failed: blank name';
  exception when others then if sqlerrm not like '%table name%' then raise; end if; end;
  -- Holds: picking a seat reserves it for everyone else; picking another moves the hold; taking the seat clears it.
  perform fy.poker_hold_seat(tbl, 3);
  perform fy.poker_hold_seat(tbl, 4);
  pj := fy.poker_current(); assert jsonb_array_length(pj->'holds') = 1 and (pj->'holds'->0->>'seat_no')::int = 4
     and pj->'holds'->0->>'nickname' = 'Pants', 'one hold per member, on the last seat picked';
  begin perform fy.poker_hold_seat(tbl, 1); raise exception 'should have failed: hold a taken seat';
  exception when others then if sqlerrm not like '%seat is taken%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  begin perform fy.poker_take_seat(tbl, 4, 'Spare'); raise exception 'should have failed: seat held by Pants';
  exception when others then if sqlerrm not like '%seat is held%' then raise; end if; end;
  begin perform fy.poker_hold_seat(tbl, 4); raise exception 'should have failed: hold a held seat';
  exception when others then if sqlerrm not like '%seat is held%' then raise; end if; end;
  perform fy.poker_hold_seat(tbl, 5);
  perform fy.poker_release_hold(tbl);
  pj := fy.poker_current(); assert jsonb_array_length(pj->'holds') = 1, 'releasing drops only my hold';
  -- An expired hold no longer blocks anyone.
  perform pg_temp.as_owner();
  update fy.poker_hold set expires_at = now() - interval '1 second' where table_id = tbl and member_id = pants;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  pj := fy.poker_current(); assert jsonb_array_length(pj->'holds') = 0, 'expired holds are not shown';
  perform fy.poker_hold_seat(tbl, 4);
  perform fy.poker_release_hold(tbl);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform fy.poker_hold_seat(tbl, 4);
  d := fy.poker_take_seat(tbl, 4, 'Pantsy');
  assert d = 'https://www.pokernow.com/games/pglabc123', 'take_seat returns the link';
  pj := fy.poker_current(); assert jsonb_array_length(pj->'seats') = 2, 'two seats show';
  assert jsonb_array_length(pj->'holds') = 0, 'taking the seat clears the hold';
  assert pj->'seats'->0->>'nickname' = 'The Sock' and pj->'seats'->1->>'table_name' = 'Pantsy', 'seat roster carries names';
  -- Leaving frees the seat; the member can sit again.
  perform fy.poker_leave_seat(tbl);
  pj := fy.poker_current(); assert jsonb_array_length(pj->'seats') = 1, 'leaving frees the seat';
  perform fy.poker_take_seat(tbl, 4, 'Pantsy');
  -- Seats and holds cannot be written around the RPCs.
  begin insert into fy.poker_seat (table_id, seat_no, member_id, table_name) values (tbl, 9, pants, 'x'); raise exception 'should have failed: direct seat insert';
  exception when insufficient_privilege then null; end;
  begin insert into fy.poker_hold (table_id, member_id, seat_no, expires_at) values (tbl, pants, 9, now() + interval '1 minute'); raise exception 'should have failed: direct hold insert';
  exception when insufficient_privilege then null; end;
  -- A seated game cannot be closed until the docket is filed (by anyone but the leader).
  begin perform fy.poker_close(tbl); raise exception 'should have failed: close before the docket';
  exception when others then if sqlerrm not like '%file the docket%' then raise; end if; end;

  -- Docket: only the initiator or the leader; only seated players; needs a winner among them.
  begin perform fy.poker_file_docket(tbl, jsonb_build_array(jsonb_build_object('member_id', sock, 'buy_ins', 1), jsonb_build_object('member_id', pants, 'buy_ins', 2)), sock);
    raise exception 'should have failed: Pants is not the initiator';
  exception when others then if sqlerrm not like '%not allowed%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin perform fy.poker_file_docket(tbl, jsonb_build_array(jsonb_build_object('member_id', sock, 'buy_ins', 1), jsonb_build_object('member_id', spare, 'buy_ins', 2)), sock);
    raise exception 'should have failed: Spare is not seated';
  exception when others then if sqlerrm not like '%seated%' then raise; end if; end;
  ev := fy.poker_file_docket(tbl, jsonb_build_array(jsonb_build_object('member_id', sock, 'buy_ins', 1), jsonb_build_object('member_id', pants, 'buy_ins', 2)), sock);
  perform pg_temp.as_owner();
  select amount into n from fy.iou where event_id = ev and payer_id = pants and payee_id = sock; assert n = 2, 'Pants owes Sock 2';
  select entered_by::text into d from fy.event where id = ev; assert d = sock::text, 'filed by the initiator, not the leader';
  select points into n from fy.score_entry where event_id = ev and member_id = sock; assert n = 3, 'Sock gets the pot of 3';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin perform fy.poker_file_docket(tbl, jsonb_build_array(jsonb_build_object('member_id', sock, 'buy_ins', 1), jsonb_build_object('member_id', pants, 'buy_ins', 2)), sock);
    raise exception 'should have failed: filed twice';
  exception when others then if sqlerrm not like '%already filed%' then raise; end if; end;

  -- Board and debts see the night; the undo list is for the filer and the leader only, with the buy-ins to edit.
  pj := fy.poker_board(now() - interval '1 day', now() + interval '1 day');
  assert (pj->>'games')::int >= 1, 'board counts the game';
  assert exists (select 1 from jsonb_array_elements(pj->'rows') x where x->>'nickname' = 'The Sock' and (x->>'won')::int >= 1), 'winner is on the board';
  assert jsonb_array_length(pj->'recent') = 1, 'filer sees the fresh docket';
  assert (pj->'recent'->0->'picks'->>(sock::text))::int = 1 and (pj->'recent'->0->'picks'->>(pants::text))::int = 2, 'picks come back for Edit';
  assert (pj->'recent'->0->>'left_secs')::int between 1 and 900, 'window counts down';
  pj := fy.poker_debts();
  assert exists (select 1 from jsonb_array_elements(pj) x where x->>'nickname' = 'Pants' and (x->>'total')::int >= 2), 'Pants shows as owing';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  assert jsonb_array_length(fy.poker_board(now() - interval '1 day', now() + interval '1 day')->'recent') = 0, 'other members do not see the undo list';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  assert jsonb_array_length(fy.poker_board(now() - interval '1 day', now() + interval '1 day')->'recent') = 1, 'leader sees it';

  -- Undo: not by a bystander; the filer can; then the docket can be filed again (Edit).
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  begin perform fy.poker_undo_docket(tbl); raise exception 'should have failed: bystander undo';
  exception when others then if sqlerrm not like '%not allowed%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  perform fy.poker_undo_docket(tbl);
  perform pg_temp.as_owner();
  select count(*) into n from fy.event where id = ev and voided_at is not null; assert n = 1, 'undo voids the event';
  select count(*) into n from fy.iou where event_id = ev and state = 'settled'; assert n = 1, 'undo closes its IOU';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  ev2 := fy.poker_file_docket(tbl, jsonb_build_array(jsonb_build_object('member_id', sock, 'buy_ins', 2), jsonb_build_object('member_id', pants, 'buy_ins', 2)), pants);
  -- Back-date the filing: past 15 minutes nobody can undo it.
  perform pg_temp.as_owner();
  update fy.event set created_at = now() - interval '16 minutes' where id = ev2;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin perform fy.poker_undo_docket(tbl); raise exception 'should have failed: window shut';
  exception when others then if sqlerrm not like '%15 minutes%' then raise; end if; end;
  assert jsonb_array_length(fy.poker_board(now() - interval '1 day', now() + interval '1 day')->'recent') = 0, 'window shut, no Edit / Undo';

  -- Close: once the docket is filed, any member closes; a new table can then start.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform fy.poker_close(tbl);
  assert fy.poker_current() is null, 'closed table is gone';
  perform fy.poker_close(tbl);   -- closing twice is a no-op
  tbl2 := fy.poker_start();
  assert tbl2 <> tbl, 'a new table starts after close';
  -- The leader may set the link on someone else's table; that opens it and seats nobody (not Pants, not the leader).
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.poker_set_link(tbl2, 'https://www.pokernow.club/games/pgl-xyz_9');
  pj := fy.poker_current();
  assert pj->>'status' = 'open' and jsonb_array_length(pj->'seats') = 0, 'the leader opening a member''s table seats nobody';
  -- Pants, the initiator, takes a seat through the card.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform fy.poker_take_seat(tbl2, 1, 'Pants');
  -- Seated, no docket: a member cannot close it, the leader can (to unstick a night).
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  begin perform fy.poker_close(tbl2); raise exception 'should have failed: seated game, no docket';
  exception when others then if sqlerrm not like '%file the docket%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.poker_close(tbl2);
  assert fy.poker_current() is null, 'leader closed the unfiled table';
  -- Nobody sat: any member closes straight away.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  tbl2 := fy.poker_start();
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform fy.poker_close(tbl2);
  assert fy.poker_current() is null, 'empty table closes for anyone';
  -- Open, but nobody took a seat yet (the initiator's card only holds one): any member closes it, and its holds go.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  tbl2 := fy.poker_start();
  perform fy.poker_set_link(tbl2, 'https://www.pokernow.com/games/pglnobody1');
  perform fy.poker_hold_seat(tbl2, 1);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  pj := fy.poker_current();
  assert pj->>'id' = tbl2::text and pj->>'status' = 'open' and jsonb_array_length(pj->'seats') = 0
     and jsonb_array_length(pj->'holds') = 1, 'an open table with a hold and no seats';
  perform fy.poker_close(tbl2);
  assert fy.poker_current() is null, 'an open table nobody sat at closes for any member';
  perform pg_temp.as_owner();
  select status into st from fy.poker_table where id = tbl2; assert st = 'closed', 'the open table is closed, got ' || coalesce(st, 'null');
  select count(*) into n from fy.poker_hold where table_id = tbl2; assert n = 0, 'closing wipes the table''s holds, got ' || n;
  -- A table left over from yesterday neither shows nor blocks a new one.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  tbl := fy.poker_start();
  perform pg_temp.as_owner();
  update fy.poker_table set created_at = now() - interval '13 hours' where id = tbl;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  assert fy.poker_current() is null, 'stale table is not shown';
  tbl2 := fy.poker_start();
  perform pg_temp.as_owner();
  select status into st from fy.poker_table where id = tbl; assert st = 'closed', 'stale table auto-closed';

  -- record_poker_result and void_event are still leader-only; the internals are not callable at all.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin perform fy.record_poker_result(jsonb_build_array(jsonb_build_object('member_id', sock, 'buy_ins', 1), jsonb_build_object('member_id', pants, 'buy_ins', 1)), sock);
    raise exception 'should have failed: member records a night directly';
  exception when others then if sqlerrm not like '%not allowed%' then raise; end if; end;
  begin perform fy.void_event(ev2); raise exception 'should have failed: member voids directly';
  exception when others then if sqlerrm not like '%not allowed%' then raise; end if; end;
  begin perform fy._record_poker_result(sock, '[]'::jsonb, sock); raise exception 'should have failed: internal function';
  exception when insufficient_privilege then null; end;

  -- Revolut link: the owner sets it, bad ones are refused, other members can read it.
  update fy.member set revolut_url = 'https://revolut.me/thesock' where id = sock;
  begin update fy.member set revolut_url = 'javascript:alert(1)' where id = sock; raise exception 'should have failed: bad revolut link';
  exception when check_violation then null; end;
  begin update fy.member set revolut_url = 'http://revolut.me/thesock' where id = sock; raise exception 'should have failed: http revolut link';
  exception when check_violation then null; end;
  begin update fy.member set revolut_url = 'https://revolut.me/thesock?x=1' where id = sock; raise exception 'should have failed: extra path or query';
  exception when check_violation then null; end;
  begin update fy.member set revolut_url = 'https://revolut.me/thesock/' where id = sock; raise exception 'should have failed: trailing slash';
  exception when check_violation then null; end;
  assert (fy.me()).revolut_url = 'https://revolut.me/thesock', 'me() carries the link';
  -- New User Set-up: the member picks a logo and finishes; bad logo URLs are refused.
  update fy.member set avatar_url = 'https://example.supabase.co/storage/v1/object/public/logos/sock.png', setup_at = now() where id = sock;
  begin update fy.member set avatar_url = 'javascript:alert(1)' where id = sock; raise exception 'should have failed: bad logo url';
  exception when check_violation then null; end;
  begin update fy.member set avatar_url = 'https://x.y/a"b.png' where id = sock; raise exception 'should have failed: quote in logo url';
  exception when check_violation then null; end;
  assert (fy.me()).avatar_url like 'https://example.supabase.co/%' and (fy.me()).setup_at is not null, 'me() carries the logo and set-up time';
  select avatar_url into d from fy.v_members_public where id = sock; assert d like 'https://example.supabase.co/%', 'public view carries the logo';
  -- Logos: leader only, up to 8, replaces the set; a removed chosen logo falls back to the avatar key.
  begin perform fy.set_member_logos(sock, '[{"slot":1,"name":"Hank","url":"https://example.supabase.co/l1.png"}]'); raise exception 'should have failed: member sets logos';
  exception when others then if sqlerrm not like '%not allowed%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.set_member_logos(sock, '[{"slot":1,"name":"Hank","url":"https://example.supabase.co/storage/v1/object/public/logos/sock.png"},{"slot":2,"name":"The Chick","url":"https://example.supabase.co/l2.png"}]');
  select count(*) into n from fy.member_logo where member_id = sock; assert n = 2, 'two logos set';
  perform fy.set_member_logos(sock, '[{"slot":1,"name":"Only","url":"https://example.supabase.co/l9.png"}]');
  select count(*) into n from fy.member_logo where member_id = sock; assert n = 1, 'logos replaced';
  perform pg_temp.as_owner();
  select avatar_url into d from fy.member where id = sock; assert d is null, 'removed logo falls back to the avatar key';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  select count(*) into n from fy.member_logo where member_id = sock; assert n = 1, 'members read each other''s palettes';
  begin insert into fy.member_logo (member_id, slot, name, url) values (pants, 1, 'x', 'https://x.y/a.png'); raise exception 'should have failed: direct logo insert';
  exception when insufficient_privilege then null; end;
  -- Poker feeds: members read the five stories and five videos; a signed-in stranger reads nothing.
  pj := fy.poker_feeds();
  assert jsonb_array_length(pj->'news') = 5 and jsonb_array_length(pj->'videos') = 5, 'feeds carry 5 + 5';
  assert pj->'videos'->0->>'youtube_id' ~ '^[A-Za-z0-9_-]{11}$', 'video ids are YouTube ids';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000005');
  assert fy.poker_feeds() is null, 'no profile reads no feeds';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  select revolut_url into d from fy.member where id = sock; assert d = 'https://revolut.me/thesock', 'members read pay-me links';
  update fy.member set revolut_url = 'https://revolut.me/pants' where id = sock;
  perform pg_temp.as_owner();
  select revolut_url into d from fy.member where id = sock; assert d = 'https://revolut.me/thesock', 'cannot set another member''s link';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000005');
  select count(*) into n from fy.member; assert n = 0, 'no-profile account still reads no members';

  -- ===== The Humidor =====
  -- Users: 1 RAY (leader), 2 Sock, 3 Pants, 4 Spare (never sends a taste), 5 a signed-in account with no profile.
  -- Errors are checked by SQLSTATE: 42501 not allowed, 23505 duplicate, 55000 not now, 22023 bad input.

  -- A signed-in account with no profile reads nothing and cannot send a taste.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000005');
  assert fy.humidor_current() is null, 'no profile reads no humidor';
  begin perform fy.humidor_submit_prefs('{"size":"Robusto"}'); raise exception 'should have failed: no profile sends a taste';
  exception when others then if sqlstate <> '42501' then raise; end if; end;

  -- A member cannot run the leader's buttons, or read the tables around the RPCs.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin perform fy.humidor_open_round(); raise exception 'should have failed: member opens a round';
  exception when others then if sqlstate <> '42501' then raise; end if; end;
  begin perform fy.humidor_set_stage(1); raise exception 'should have failed: member pins the stage';
  exception when others then if sqlstate <> '42501' then raise; end if; end;
  begin perform fy.humidor_place_order(); raise exception 'should have failed: member places the order';
  exception when others then if sqlstate <> '42501' then raise; end if; end;
  begin select count(*) into n from fy.humidor_round; raise exception 'should have failed: member reads humidor_round directly';
  exception when insufficient_privilege then null; end;

  -- Stage pin: league-wide, works with no round open, 0 to 4 or null.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.humidor_set_stage(3);
  pj := fy.humidor_current();
  assert pj->>'stage' = '3', 'stage pinned to 3, got ' || coalesce(pj->>'stage', 'null');
  assert jsonb_typeof(pj->'round') = 'null', 'no round open yet';
  begin perform fy.humidor_set_stage(5); raise exception 'should have failed: stage 5';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  perform fy.humidor_set_stage(null);
  assert fy.humidor_current()->>'stage' is null, 'stage pin cleared';

  -- Opening: one open round per league.
  hr := fy.humidor_open_round();
  begin perform fy.humidor_open_round(); raise exception 'should have failed: a second open round';
  exception when others then if sqlstate <> '23505' then raise; end if; end;
  pj := fy.humidor_current();
  assert pj->'round'->>'id' = hr::text and pj->'round'->>'status' = 'collecting' and (pj->'round'->>'n')::int = 1, 'round 1 is collecting';

  -- Prefs: a member submits twice and keeps one row; ranking is not open yet.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  perform fy.humidor_submit_prefs('{"size":"Robusto","budget":"Under £15"}');
  perform fy.humidor_submit_prefs('{"size":"Corona","budget":"Under £15"}');
  begin perform fy.humidor_cast_ranking('{0,1,2}'); raise exception 'should have failed: ranking while collecting';
  exception when others then if sqlstate <> '55000' then raise; end if; end;
  begin perform fy.humidor_submit_prefs('[1,2,3]'); raise exception 'should have failed: prefs not an object';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  begin perform fy.humidor_submit_prefs(jsonb_build_object('notes', repeat('a', 5000))); raise exception 'should have failed: prefs over 4 KB';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform fy.humidor_submit_prefs('{"size":"Robusto"}');
  perform pg_temp.as_owner();
  select count(*) into n from fy.humidor_pref where round_id = hr and member_id = sock; assert n = 1, 'two submits leave one row, got ' || n;
  select prefs->>'size' into d from fy.humidor_pref where round_id = hr and member_id = sock; assert d = 'Corona', 'the second submit wins';

  -- Posting options: hostile input is refused server side; names are text and stored unchanged.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  begin perform fy.humidor_post_options('[{"name":"A"},{"name":"B"}]'); raise exception 'should have failed: two options';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  begin perform fy.humidor_post_options('[{"name":"A","img":"javascript:alert(1)"},{"name":"B"},{"name":"C"}]'); raise exception 'should have failed: javascript img';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  begin perform fy.humidor_post_options('[{"name":"A","url":"https://shop.example/a\"b"},{"name":"B"},{"name":"C"}]'); raise exception 'should have failed: quote in url';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  begin perform fy.humidor_post_options('[{"name":"  "},{"name":"B"},{"name":"C"}]'); raise exception 'should have failed: blank name';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  begin perform fy.humidor_post_options(jsonb_build_array(jsonb_build_object('name', 'A', 'notes', repeat('a', 17000)),
                                                           jsonb_build_object('name', 'B'), jsonb_build_object('name', 'C')));
    raise exception 'should have failed: options over 16 KB';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  perform fy.humidor_post_options('[{"name":"<img src=x onerror=alert(1)>","price":"£9","url":"https://shop.example/a"},{"name":"Option B","price":"10-15","img":""},{"name":"Option C","price":"£12.50","img":"https://shop.example/c.jpg"}]');
  pj := fy.humidor_current();
  assert pj->'round'->>'status' = 'ranking', 'three options move the round to ranking';
  assert pj->'round'->'options'->0->>'name' = '<img src=x onerror=alert(1)>', 'names are stored unchanged';
  -- Reopen: back to collecting, then the same three are posted again (no ballots exist yet, so nothing is lost).
  perform fy.humidor_reopen_collect();
  assert fy.humidor_current()->'round'->>'status' = 'collecting', 'reopen goes back to collecting';
  begin perform fy.humidor_reopen_collect(); raise exception 'should have failed: reopen while collecting';
  exception when others then if sqlstate <> '55000' then raise; end if; end;
  perform fy.humidor_post_options(pj->'round'->'options');
  pj := fy.humidor_current();
  assert pj->'round'->>'status' = 'ranking' and pj->'round'->'options'->2->>'price' = '£12.50', 'reposting returns to ranking with the same options';

  -- Ranking: only members who sent a taste; a permutation of 0..2.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  begin perform fy.humidor_cast_ranking('{0,1,2}'); raise exception 'should have failed: ranking with no taste sent';
  exception when others then if sqlstate <> '42501' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin perform fy.humidor_cast_ranking('{0,0,1}'); raise exception 'should have failed: option ranked twice';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  perform fy.humidor_cast_ranking('{2,0,1}');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform fy.humidor_cast_ranking('{0,2,1}');

  -- Tie-break A: options 0 and 2 have 5 points and one first each, so the lowest index wins.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  hw := fy.humidor_close_ranking();
  assert hw = 0, 'tie on points and firsts goes to option 0, got ' || hw;

  -- Tie-break on firsts: {1,0,2} and {2,0,1} give every option 4 points; options 1 and 2 have a first, 0 has none.
  perform pg_temp.as_owner();
  update fy.humidor_round set status = 'ranking', winner = null where id = hr;
  delete from fy.humidor_ballot where round_id = hr;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  perform fy.humidor_cast_ranking('{1,0,2}');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform fy.humidor_cast_ranking('{2,0,1}');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  hw := fy.humidor_close_ranking();
  assert hw = 1, 'most firsts beats the lower index, got ' || hw;

  -- Tie-break B, same round: {2,0,1} and {2,1,0} make option 2 the winner.
  perform pg_temp.as_owner();
  update fy.humidor_round set status = 'ranking', winner = null where id = hr;
  delete from fy.humidor_ballot where round_id = hr;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  perform fy.humidor_cast_ranking('{2,0,1}');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform fy.humidor_cast_ranking('{2,1,0}');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  hw := fy.humidor_close_ranking();
  assert hw = 2, 'option 2 wins round B, got ' || hw;

  -- Price: the share is the winner's price; _gbp reads the first number and is internal only.
  perform pg_temp.as_owner();
  select share_gbp into hn from fy.humidor_round where id = hr;
  assert hn = 12.50, 'share is the winner''s price, got ' || coalesce(hn::text, 'null');
  assert (select fy._gbp('10-15')) = 10, '_gbp(10-15) = 10';
  assert (select fy._gbp('£ 9')) = 9, '_gbp(£ 9) = 9';
  assert (select fy._gbp('ask')) is null, '_gbp(ask) is null';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin perform fy._gbp('£5'); raise exception 'should have failed: internal _gbp';
  exception when insufficient_privilege then null; end;

  -- Payments: options are frozen; mark paid is pending, the leader confirms, and a second mark never downgrades.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  begin perform fy.humidor_post_options('[{"name":"A"},{"name":"B"},{"name":"C"}]'); raise exception 'should have failed: posting while paying';
  exception when others then if sqlstate <> '55000' then raise; end if; end;
  begin perform fy.humidor_set_pay(12.50, 'javascript:alert(1)'); raise exception 'should have failed: bad pay link';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  begin perform fy.humidor_set_pay(10000, null); raise exception 'should have failed: share over £9999.99';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  begin perform fy.humidor_set_pay(-1, null); raise exception 'should have failed: negative share';
  exception when others then if sqlstate <> '22023' then raise; end if; end;
  perform fy.humidor_set_pay(12.50, 'https://revolut.me/ray');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  perform fy.humidor_mark_paid();
  perform pg_temp.as_owner();
  select state into st from fy.humidor_pay where round_id = hr and member_id = sock; assert st = 'pending', 'mark paid is pending, got ' || coalesce(st, 'null');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.humidor_confirm_paid(sock, true);
  perform pg_temp.as_owner();
  select state into st from fy.humidor_pay where round_id = hr and member_id = sock; assert st = 'confirmed', 'leader confirms, got ' || coalesce(st, 'null');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  perform fy.humidor_mark_paid();
  perform pg_temp.as_owner();
  select state into st from fy.humidor_pay where round_id = hr and member_id = sock; assert st = 'confirmed', 'a second mark paid leaves it confirmed, got ' || coalesce(st, 'null');
  -- Unconfirm deletes the row (back to not paid); confirm again so the read and archive below see one confirmed payer.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.humidor_confirm_paid(sock, false);
  perform pg_temp.as_owner();
  select count(*) into n from fy.humidor_pay where round_id = hr and member_id = sock; assert n = 0, 'unconfirm deletes the pay row, got ' || n;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  begin perform fy.humidor_confirm_paid(gen_random_uuid(), true); raise exception 'should have failed: confirm an unknown member';
  exception when others then if sqlstate <> 'P0002' then raise; end if; end;
  perform fy.humidor_confirm_paid(sock, true);
  perform pg_temp.as_owner();
  select state into st from fy.humidor_pay where round_id = hr and member_id = sock; assert st = 'confirmed', 'confirmed again, got ' || coalesce(st, 'null');
  -- The read carries every list with names.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  pj := fy.humidor_current();
  assert jsonb_array_length(pj->'round'->'prefs') = 2 and jsonb_array_length(pj->'round'->'ballots') = 2
     and jsonb_array_length(pj->'round'->'pays') = 1, 'current carries prefs, ballots and pays';
  assert pj->'round'->'pays'->0->>'nickname' = 'The Sock' and pj->'round'->'pays'->0->>'state' = 'confirmed', 'pays carry the nickname and state';
  assert pj->'round'->>'revolut_url' = 'https://revolut.me/ray' and (pj->'round'->>'share_gbp')::numeric = 12.50, 'current carries the pay link and share';

  -- Closing: the order closes the round into the archive.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.humidor_place_order();
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  pj := fy.humidor_archive();
  assert jsonb_array_length(pj) = 1 and (pj->0->>'winner')::int = 2, 'archive holds 1 round, winner 2';
  assert (pj->0->>'voters')::int = 2 and pj->0->'points' = '[3, 3, 6]'::jsonb, 'archive carries voters and points, got ' || (pj->0->'points')::text;
  assert fy.humidor_current()->>'round' is null, 'no open round after the order';
  -- The next round is number 2.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  hr := fy.humidor_open_round();
  assert (fy.humidor_current()->'round'->>'n')::int = 2, 'the next round is number 2';

  -- Birthday: a member sets their own day and month; fy.me() carries them; month 13 is refused.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  update fy.member set birth_day = 14, birth_month = 2 where id = sock;
  assert (fy.me()).birth_month = 2 and (fy.me()).birth_day = 14, 'me() carries the birthday';
  begin update fy.member set birth_month = 13 where id = sock; raise exception 'should have failed: month 13';
  exception when check_violation then null; end;

  raise notice 'ALL TESTS PASSED';
end $$;

-- ---- Slice 1 · Task 1: rooms registry, member links, tagline, claim expiry ----
do $$
declare ray uuid; sock uuid; pants uuid; ed uuid; n int; tok text; t text;
begin
  perform pg_temp.as_owner();
  select id into ray from fy.member where nickname = 'RAY';
  select id into sock from fy.member where nickname = 'The Sock';
  select id into pants from fy.member where nickname = 'Pants';

  -- Rooms registry seeded; members read it, nobody writes it from the API.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  select count(*) into n from fy.room where status = 'stub'; assert n >= 4, 'at least 4 stub rooms, got ' || n;
  select count(*) into n from fy.room where id = 'humidor' and status = 'live' and path = 'humidor.html'; assert n = 1, 'humidor is live in the registry';
  select count(*) into n from fy.room where grp = 'next'; assert n = 5, 'five holding rooms, got ' || n;
  select count(*) into n from fy.room where parent_id = 'humidor'; assert n = 4, 'humidor has four sub-pages (vote, results, archive, admin; v2.0 is its own item), got ' || n;
  begin
    insert into fy.room (id, label, path, icon, status, grp, sort) values ('hack', 'Hack', 'x.html', 'ph-x', 'stub', 'home', 99);
    raise exception 'should have failed: member wrote fy.room';
  exception when insufficient_privilege then null; end;

  -- Member links: Sock sets his own, Revolut syncs member.revolut_url, Pants sees none of Sock's, leader sees all.
  perform fy.set_my_links(jsonb_build_array(
    jsonb_build_object('provider', 'revolut', 'handle', 'https://revolut.me/socko', 'enabled', true),
    jsonb_build_object('provider', 'steam', 'handle', 'sock_the_steam', 'enabled', false)));
  select count(*) into n from fy.member_link where member_id = sock; assert n = 2, 'Sock has two links, got ' || n;
  select revolut_url into t from fy.member where id = sock; assert t = 'https://revolut.me/socko', 'revolut link syncs member.revolut_url, got ' || coalesce(t, 'null');
  begin
    perform fy.set_my_links(jsonb_build_array(jsonb_build_object('provider', 'myspace', 'handle', 'x', 'enabled', true)));
    raise exception 'should have failed: unknown provider';
  exception when others then if sqlerrm not like 'unknown provider%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  select count(*) into n from fy.member_link where member_id = sock; assert n = 0, 'Pants must not read Sock''s links';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  select count(*) into n from fy.member_link where member_id = sock; assert n = 2, 'leader reads all links';

  -- Tagline: own yes, 81 chars no, another member's no.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  update fy.member set tagline = 'Here for the beans' where id = sock;
  assert (fy.me()).tagline = 'Here for the beans', 'me() carries the tagline';
  begin update fy.member set tagline = repeat('x', 81) where id = sock; raise exception 'should have failed: 81-char tagline';
  exception when check_violation then null; end;
  update fy.member set tagline = 'gotcha' where id = pants;
  perform pg_temp.as_owner();
  select count(*) into n from fy.member where id = pants and tagline = 'gotcha'; assert n = 0, 'a member cannot set another''s tagline';

  -- Claim expiry: an expired link peeks nothing and cannot be claimed; a fresh one still works.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  ed := fy.create_member('Expired Ed', 'goat');
  tok := fy.issue_claim_link(ed, -1);
  perform pg_temp.as_anon();
  assert fy.claim_peek(tok) is null, 'an expired link peeks nothing';
  perform pg_temp.as_owner();
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'newbie7@test.local', '', '{"provider":"discord"}', '{}', now(), now());
  insert into auth.identities (user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000007', 'discord', '777', '{"sub":"444"}', now(), now(), now());
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000007');
  begin
    perform fy.claim_profile(tok);
    raise exception 'should have failed: expired link claimed';
  exception when others then if sqlerrm not like 'link expired%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  tok := fy.issue_claim_link(ed);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000007');
  assert fy.claim_profile(tok) = ed, 'fresh link claims Expired Ed';

  raise notice 'TASK 1 TESTS PASSED';
end $$;

-- ---- Slice 1 · Task 2: yard wall (posts, likes, suggestions) ----
do $$
declare ray uuid; sock uuid; pants uuid; p1 uuid; p2 uuid; n int; t text;
begin
  perform pg_temp.as_owner();
  select id into ray from fy.member where nickname = 'RAY';
  select id into sock from fy.member where nickname = 'The Sock';
  select id into pants from fy.member where nickname = 'Pants';

  -- Sock posts; everyone reads it; the API can never write the table directly.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  p1 := fy.wall_post('First squawk on the wall.');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  select body into t from fy.post where id = p1; assert t = 'First squawk on the wall.', 'Pants reads Sock''s post';
  begin
    insert into fy.post (member_id, body) values (pants, 'backdoor');
    raise exception 'should have failed: direct insert into fy.post';
  exception when insufficient_privilege then null; end;

  -- Body rules live in the DB: 281 chars and whitespace-only are refused.
  begin p2 := fy.wall_post(repeat('x', 281)); raise exception 'should have failed: 281-char post';
  exception when check_violation then null; end;
  begin p2 := fy.wall_post('   '); raise exception 'should have failed: whitespace-only post';
  exception when check_violation then null; end;

  -- One reaction per member per post; the like toggles.
  perform fy.wall_like(p1, true);
  perform fy.wall_like(p1, true);
  perform pg_temp.as_owner();
  select count(*) into n from fy.post_like where post_id = p1; assert n = 1, 'a double like stays one like, got ' || n;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform fy.wall_like(p1, false);
  perform pg_temp.as_owner();
  select count(*) into n from fy.post_like where post_id = p1; assert n = 0, 'unlike removes the like';

  -- Delete own only; the leader deletes (and pins) anything.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  begin
    perform fy.wall_delete(p1);
    raise exception 'should have failed: Pants deleted Sock''s post';
  exception when others then if sqlerrm not like 'not your post%' then raise; end if; end;
  begin
    perform fy.pin_post(p1, true);
    raise exception 'should have failed: non-leader pinned';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.pin_post(p1, true);
  perform pg_temp.as_owner();
  select count(*) into n from fy.post where id = p1 and pinned_at is not null; assert n = 1, 'leader pin sets pinned_at';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  perform fy.wall_delete(p1);
  perform pg_temp.as_owner();
  select count(*) into n from fy.post where id = p1; assert n = 0, 'Sock deleted his own post';

  -- Suggestions: own rows only; the leader reads the lot; empty body refused.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  perform fy.suggest('arcade', 'Pinball cabinet, obviously.');
  begin perform fy.suggest('arcade', '  '); raise exception 'should have failed: empty suggestion';
  exception when check_violation then null; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  select count(*) into n from fy.suggestion where member_id = sock; assert n = 0, 'Pants must not read Sock''s suggestions';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  select count(*) into n from fy.suggestion where member_id = sock; assert n = 1, 'leader reads all suggestions';

  -- Realtime: the wall tables are in the publication.
  perform pg_temp.as_owner();
  select count(*) into n from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'fy' and tablename in ('post', 'post_like');
  assert n = 2, 'post and post_like are published for realtime, got ' || n;

  raise notice 'TASK 2 TESTS PASSED';
end $$;

-- ---- Slice 1 · Task 3: pools, group events, admin audit + correction RPCs ----
do $$
declare ray uuid; sock uuid; pants uuid; n int; t text; i1 uuid; ev uuid; ev2 uuid; ev3 uuid; pl uuid;
begin
  perform pg_temp.as_owner();
  select id into ray from fy.member where nickname = 'RAY';
  select id into sock from fy.member where nickname = 'The Sock';
  select id into pants from fy.member where nickname = 'Pants';

  -- The audit log is the leader's: a member's select comes back empty, whatever is in it.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.admin_set_member(sock, 'tagline', 'warm-up row');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  select count(*) into n from fy.admin_edit; assert n = 0, 'member sees no audit rows, got ' || n;
  -- Every admin RPC refuses a non-leader.
  begin
    perform fy.admin_add_iou(sock, pants, 5, 'test');
    raise exception 'should have failed: non-leader admin_add_iou';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end;
  begin
    perform fy.admin_set_member(sock, 'tagline', 'hacked');
    raise exception 'should have failed: non-leader admin_set_member';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end;

  -- admin_set_member: whitelisted field changes land and are logged; others refused.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.admin_set_member(sock, 'tagline', 'Fixed by the house');
  perform pg_temp.as_owner();
  select tagline into t from fy.member where id = sock; assert t = 'Fixed by the house', 'admin set the tagline';
  select count(*) into n from fy.admin_edit where tbl = 'member' and row_id = sock::text and field = 'tagline' and new = 'Fixed by the house';
  assert n = 1, 'tagline edit logged, got ' || n;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  begin
    perform fy.admin_set_member(sock, 'discord_id', '999');
    raise exception 'should have failed: field not allowed';
  exception when others then if sqlerrm not like 'field not allowed%' then raise; end if; end;

  -- IOU corrections: add, resize, delete — each one logged.
  i1 := fy.admin_add_iou(sock, pants, 5, 'missed side bet');
  perform pg_temp.as_owner();
  select count(*) into n from fy.iou where id = i1 and payer_id = sock and payee_id = pants and amount = 5 and state = 'open';
  assert n = 1, 'admin IOU row created';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.admin_set_iou(i1, 7);
  perform pg_temp.as_owner();
  select amount into n from fy.iou where id = i1; assert n = 7, 'admin IOU resized';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.admin_delete_iou(i1);
  perform pg_temp.as_owner();
  select count(*) into n from fy.iou where id = i1; assert n = 0, 'admin IOU deleted';
  select count(*) into n from fy.admin_edit where tbl = 'iou' and row_id = i1::text; assert n = 3, 'three IOU edits logged, got ' || n;

  -- Docket corrections: edit void-and-refiles with the new winner; netting follows; delete voids.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  ev := fy.record_poker_result(
    jsonb_build_array(jsonb_build_object('member_id', ray, 'buy_ins', 1),
                      jsonb_build_object('member_id', sock, 'buy_ins', 1)), ray, now(), 'task3 night');
  ev2 := fy.admin_edit_docket(ev, jsonb_build_array(jsonb_build_object('member_id', ray, 'buy_ins', 1),
                                                    jsonb_build_object('member_id', sock, 'buy_ins', 2)), sock);
  perform pg_temp.as_owner();
  select count(*) into n from fy.event where id = ev and voided_at is not null; assert n = 1, 'edited docket voids the old event';
  select count(*) into n from fy.iou where event_id = ev2 and payer_id = ray and payee_id = sock and amount = 1;
  assert n = 1, 'refiled docket pays the new winner';
  select count(*) into n from fy.admin_edit where tbl = 'event' and row_id = ev::text; assert n >= 1, 'docket edit logged';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.admin_delete_docket(ev2);
  perform pg_temp.as_owner();
  select count(*) into n from fy.event where id = ev2 and voided_at is not null; assert n = 1, 'deleted docket is voided';

  -- Pools: members read; the leader sets results and payouts and deletes, all logged.
  insert into fy.pool (fixture, kickoff) values ('ARS v CHE', now() + interval '1 day') returning id into pl;
  insert into fy.pool_call (pool_id, member_id, call, stake) values (pl, sock, '2-1', 1);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  select count(*) into n from fy.pool where id = pl; assert n = 1, 'member reads pools';
  begin
    update fy.pool set result = '9-0' where id = pl;
    raise exception 'should have failed: member wrote fy.pool';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.admin_set_pool(pl, '2-1');
  perform fy.admin_set_payout(pl, sock, 10);
  perform pg_temp.as_owner();
  select result into t from fy.pool where id = pl; assert t = '2-1', 'pool result set';
  select payout into n from fy.pool_call where pool_id = pl and member_id = sock; assert n = 10, 'payout set';
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.admin_delete_pool(pl);
  perform pg_temp.as_owner();
  select count(*) into n from fy.pool where id = pl; assert n = 0, 'pool deleted';
  select count(*) into n from fy.pool_call where pool_id = pl; assert n = 0, 'pool calls cascade';
  select count(*) into n from fy.admin_edit where tbl = 'pool' and row_id = pl::text; assert n = 3, 'three pool edits logged, got ' || n;

  -- Group events: table only this slice; members read, nobody writes from the API.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  begin
    insert into fy.group_event (title, date, cost, pot) values ('Heist', current_date, 5, 0);
    raise exception 'should have failed: member wrote fy.group_event';
  exception when insufficient_privilege then null; end;
  select count(*) into n from fy.group_event; assert n = 0, 'group events readable (and empty)';

  raise notice 'TASK 3 TESTS PASSED';
end $$;

-- ---- Slice 1 · Task 15: admin edits a room's status (Site tab) ----
do $$
declare n int;
begin
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  begin
    perform fy.admin_set_room('calendar', 'ship');
    raise exception 'should have failed: non-leader set a room status';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.admin_set_room('calendar', 'ship');
  begin
    perform fy.admin_set_room('calendar', 'bogus');
    raise exception 'should have failed: bad status';
  exception when check_violation then null; end;
  perform pg_temp.as_owner();
  select count(*) into n from fy.room where id = 'calendar' and status = 'ship'; assert n = 1, 'room status changed';
  select count(*) into n from fy.admin_edit where tbl = 'room' and row_id = 'calendar'; assert n = 1, 'room edit logged';
  raise notice 'TASK 15 TESTS PASSED';
end $$;

-- ---- Final review fixes: tk-denominated views, admin_set_member gaps, payee confirm ----
do $$
declare ray uuid; sock uuid; pants uuid; n int; ev uuid; c1 uuid; c2 uuid;
        owes0 int; owed0 int; net0 int; net1 int; a uuid; b uuid; v text; vu text; st text;
begin
  select id into ray from fy.member where nickname = 'RAY';
  select id into sock from fy.member where nickname = 'The Sock';
  select id into pants from fy.member where nickname = 'Pants';
  a := least(ray, sock); b := greatest(ray, sock);

  -- Baselines: earlier blocks leave live IOUs behind, so assert deltas, not totals.
  perform pg_temp.as_owner();
  select owes into owes0 from fy.v_badges where member_id = sock;
  select owed into owed0 from fy.v_badges where member_id = ray;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  select coalesce((select net from fy.netting() where member_a = a and member_b = b), 0) into net0;

  -- One poker night (Sock loses 2 buy-ins = 10 tk) plus a 3 tk correction: tk everywhere.
  ev := fy.record_poker_result(jsonb_build_array(
          jsonb_build_object('member_id', ray, 'buy_ins', 1),
          jsonb_build_object('member_id', sock, 'buy_ins', 2)), ray, now(), 'units night');
  c1 := fy.admin_add_iou(sock, ray, 3, 'units correction');
  perform pg_temp.as_owner();
  select owes into n from fy.v_badges where member_id = sock;
  assert n - owes0 = 13, 'v_badges owes in tk (10 poker + 3 correction), got delta ' || (n - owes0);
  select owed into n from fy.v_badges where member_id = ray;
  assert n - owed0 = 13, 'v_badges owed in tk, got delta ' || (n - owed0);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  select coalesce((select net from fy.netting() where member_a = a and member_b = b), 0) into net1;
  if a = sock then
    assert net1 - net0 = 13, 'netting in tk (Sock owes RAY 13), got ' || (net1 - net0);
  else
    assert net0 - net1 = 13, 'netting in tk (Sock owes RAY 13), got ' || (net0 - net1);
  end if;

  -- admin_set_member: empty string clears the nullable URL fields instead of tripping their checks.
  perform fy.admin_set_member(sock, 'revolut_url', 'https://revolut.me/socko');
  perform fy.admin_set_member(sock, 'revolut_url', '');
  perform pg_temp.as_owner();
  select revolut_url into v from fy.member where id = sock;
  assert v is null, 'admin cleared revolut_url with an empty string';

  -- admin_set_member: the stock animal is settable, and picking one clears the logo override.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  perform fy.admin_set_member(sock, 'avatar_url', 'https://x.test/logo.png');
  perform fy.admin_set_member(sock, 'avatar', 'pig');
  perform pg_temp.as_owner();
  select avatar, avatar_url into v, vu from fy.member where id = sock;
  assert v = 'pig', 'admin set the stock animal, got ' || v;
  assert vu is null, 'a stock pick clears avatar_url';

  -- A non-leader payee confirms straight from open (cash changed hands in person)...
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  c1 := fy.admin_add_iou(pants, sock, 3, 'cash in hand');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');  -- Sock, the payee
  perform fy.iou_transition(c1, 'confirmed');
  perform pg_temp.as_owner();
  select state into st from fy.iou where id = c1; assert st = 'confirmed', 'payee confirmed from open';

  -- ...and from disputed, so a bulk Received? never dead-ends; the payer still cannot.
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  c2 := fy.admin_add_iou(pants, sock, 1, 'dispute path');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');  -- Pants, the payer
  perform fy.iou_transition(c2, 'marked_paid');
  begin
    perform fy.iou_transition(c2, 'confirmed');
    raise exception 'should have failed: payer cannot confirm';
  exception when others then if sqlerrm <> 'not allowed' then raise; end if; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');  -- Sock disputes, then confirms
  perform fy.iou_transition(c2, 'disputed');
  perform fy.iou_transition(c2, 'confirmed');
  perform pg_temp.as_owner();
  select state into st from fy.iou where id = c2; assert st = 'confirmed', 'payee confirmed from disputed';

  raise notice 'FINAL REVIEW FIX TESTS PASSED';
end $$;

-- ---- Worms Score Card (worms-scores.sql) ----
do $$
declare ray uuid; sock uuid; pants uuid; guest uuid; other uuid; lg uuid; g1 uuid; g2 uuid; g3 uuid; gg uuid;
        b jsonb; n int; n0 int; s0 bigint; e0 bigint;
        u_ray constant uuid := '00000000-0000-0000-0000-000000000001';
        u_sock constant uuid := '00000000-0000-0000-0000-000000000002';
        u_pants constant uuid := '00000000-0000-0000-0000-000000000003';
begin
  perform pg_temp.as_owner();
  select id into ray from fy.member where user_id = u_ray;
  select id into sock from fy.member where user_id = u_sock;
  select id into pants from fy.member where user_id = u_pants;
  insert into fy.member (league_id, nickname) values (fy._league(), 'Worm Guest') returning id into guest;
  insert into fy.league (slug, name) values ('worms-other', 'Other') returning id into lg;
  insert into fy.member (league_id, nickname) values (lg, 'Outsider') returning id into other;
  select count(*) into s0 from fy.score_entry;
  select count(*) into e0 from fy.event;

  -- Empty board; signed out cannot call anything; nobody reads or writes the tables directly.
  perform pg_temp.as_user(u_sock);
  b := fy.worms_board();
  assert (b->>'games')::int = 0 and jsonb_array_length(b->'rows') = 0 and jsonb_array_length(b->'recent') = 0, 'empty board';
  begin perform 1 from fy.worms_game; raise exception 'should have failed: direct read';
  exception when insufficient_privilege then null; end;
  begin insert into fy.worms_game (league_id) values (fy._league()); raise exception 'should have failed: direct write';
  exception when insufficient_privilege then null; end;
  begin insert into fy.worms_player (game_id, member_id) values (gen_random_uuid(), sock); raise exception 'should have failed: direct player write';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_anon();
  begin perform fy.worms_board(); raise exception 'should have failed: anon board';
  exception when insufficient_privilege then null; end;
  begin perform fy.record_worms_game(array[ray, sock], ray); raise exception 'should have failed: anon add';
  exception when insufficient_privilege then null; end;
  -- Signed in with no member row.
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
  assert fy.worms_board() is null, 'a non-member reads nothing';
  begin perform fy.record_worms_game(array[ray, sock], ray); raise exception 'should have failed: non-member add';
  exception when insufficient_privilege then null; end;

  -- Bad results write nothing.
  perform pg_temp.as_user(u_sock);
  begin perform fy.record_worms_game(array[sock], sock); raise exception 'should have failed: one player';
  exception when others then if sqlerrm not like 'need at least two%' then raise; end if; end;
  begin perform fy.record_worms_game(null, sock); raise exception 'should have failed: null players';
  exception when others then if sqlerrm not like 'need at least two%' then raise; end if; end;
  begin perform fy.record_worms_game(array[sock, null], sock); raise exception 'should have failed: null player';
  exception when others then if sqlerrm not like 'need at least two%' then raise; end if; end;
  begin perform fy.record_worms_game(array[sock, sock], sock); raise exception 'should have failed: same player twice';
  exception when others then if sqlerrm not like 'a player is listed twice' then raise; end if; end;
  begin perform fy.record_worms_game(array[sock, other], sock); raise exception 'should have failed: other league';
  exception when others then if sqlerrm not like 'unknown player' then raise; end if; end;
  begin perform fy.record_worms_game(array[sock, pants], ray); raise exception 'should have failed: winner did not play';
  exception when others then if sqlerrm not like 'winner must be%' then raise; end if; end;
  begin perform fy.record_worms_game(array[sock, pants], null); raise exception 'should have failed: no winner';
  exception when others then if sqlerrm not like 'winner must be%' then raise; end if; end;
  begin perform fy.record_worms_game(array[ray, pants], ray); raise exception 'should have failed: caller did not play';
  exception when others then if sqlerrm not like 'you can only add%' then raise; end if; end;
  perform pg_temp.as_owner();
  select count(*) into n from fy.worms_game; assert n = 0, 'failed results write nothing';

  -- A player adds one; the admin adds one they did not play. g1: Sock beats Pants and guest. g2: Pants beats Sock.
  perform pg_temp.as_user(u_sock);
  g1 := fy.record_worms_game(array[pants, sock, guest], sock);
  perform pg_temp.as_user(u_ray);
  g2 := fy.record_worms_game(array[sock, pants], pants);
  g3 := fy.record_worms_game(array[ray, guest], ray);
  -- Wins: Sock 1 of 2, Pants 1 of 2, RAY 1 of 1, guest 0 of 2. RAY leads on fewest played; Pants before Sock by name.
  b := fy.worms_board();
  assert (b->>'games')::int = 3, 'three games';
  assert (select string_agg(x->>'nickname', '|' order by o) from jsonb_array_elements(b->'rows') with ordinality r(x, o))
       = (select string_agg(m.nickname, '|' order by case m.id when ray then 1 when guest then 4 else 2 end, lower(m.nickname)) from fy.member m where m.id in (ray, sock, pants, guest)),
    'board order: wins, fewest played, name';
  assert (select string_agg(x->>'pos', ',' order by o) from jsonb_array_elements(b->'rows') with ordinality r(x, o)) = '1,2,2,4', 'level players share a position';
  select (x->>'played')::int * 10 + (x->>'won')::int into n from jsonb_array_elements(b->'rows') x where (x->>'member_id')::uuid = guest;
  assert n = 20, 'guest played 2 won 0';
  select x into b from jsonb_array_elements(b->'recent') x where (x->>'id')::uuid = g1;
  assert b->>'winner' = (select nickname from fy.member where id = sock) and jsonb_array_length(b->'others') = 2, 'recent names the winner and the rest';
  assert (b->>'entered_by')::uuid = sock and (b->>'left_secs')::int between 1 and 900, 'recent says who entered it and the time left';

  -- Undo: not by someone else, not after 15 minutes, not twice; the admin at any time.
  perform pg_temp.as_user(u_pants);
  begin perform fy.record_worms_undo(g1); raise exception 'should have failed: not theirs';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_user(u_sock);
  begin perform fy.record_worms_undo(gen_random_uuid()); raise exception 'should have failed: no such game';
  exception when no_data_found then null; end;
  perform pg_temp.as_owner();
  update fy.worms_game set created_at = now() - interval '16 minutes' where id = g1;
  perform pg_temp.as_user(u_sock);
  begin perform fy.record_worms_undo(g1); raise exception 'should have failed: too late';
  exception when others then if sqlerrm not like 'the 15 minutes%' then raise; end if; end;
  perform pg_temp.as_owner();
  update fy.worms_game set created_at = now() - interval '14 minutes' where id = g1;
  perform pg_temp.as_user(u_sock);
  perform fy.record_worms_undo(g1);
  begin perform fy.record_worms_undo(g1); raise exception 'should have failed: undone twice';
  exception when others then if sqlerrm not like 'already undone' then raise; end if; end;
  b := fy.worms_board();
  assert (b->>'games')::int = 2 and not exists (select 1 from jsonb_array_elements(b->'recent') x where (x->>'id')::uuid = g1), 'an undone game leaves the card';
  perform pg_temp.as_owner();
  select count(*) into n from fy.worms_game where id = g1 and voided_at is not null and voided_by = sock; assert n = 1, 'undone is marked, not deleted';
  select count(*) into n from fy.worms_player where game_id = g1; assert n = 3, 'its players are kept';

  -- Deleting an unclaimed member: held by a standing result, let go once it is undone.
  perform pg_temp.as_user(u_ray);
  begin perform fy.admin_delete_member(guest); raise exception 'should have failed: Worms history';
  exception when others then if sqlerrm not like '%Worms, token or league history%' then raise; end if; end;
  perform pg_temp.as_owner();
  update fy.worms_game set created_at = now() - interval '30 days' where id = g3;
  perform pg_temp.as_user(u_ray);
  perform fy.record_worms_undo(g3);
  perform fy.admin_delete_member(guest);
  perform pg_temp.as_owner();
  select count(*) into n from fy.member where id = guest; assert n = 0, 'the member is gone';
  select count(*) into n from fy.worms_game where id in (g1, g3); assert n = 2, 'the undone games stay';

  -- The last five only, newest first; and none of it reached the overall scores.
  perform pg_temp.as_user(u_ray);
  for n0 in 1..6 loop gg := fy.record_worms_game(array[ray, sock], ray); end loop;
  b := fy.worms_board();
  assert jsonb_array_length(b->'recent') = 5, 'five recent results';
  perform pg_temp.as_owner();
  select count(*) into n from fy.score_entry; assert n = s0, 'no score entries written';
  select count(*) into n from fy.event; assert n = e0, 'no events written';
  raise notice 'WORMS SCORE CARD TESTS PASSED';
end $$;

-- ---- Doom room (doom-scores.sql) ----
do $$
declare w record; b jsonb; ray uuid;
        u_ray constant uuid := '00000000-0000-0000-0000-000000000001';
        u_sock constant uuid := '00000000-0000-0000-0000-000000000002';
        u_pants constant uuid := '00000000-0000-0000-0000-000000000003';
begin
  perform pg_temp.as_owner();
  select id into ray from fy.member where user_id = u_ray;
  -- The rota: weeks run Monday to Monday, UK time, from 14 Dec 2026 on E4M3, and wrap after 24 maps.
  select * into w from fy._doom_week('2026-12-14 00:30+00'); assert w.week_no = 0 and w.episode = 4 and w.map = 3, 'week 0 is E4M3';
  select * into w from fy._doom_week('2026-12-13 23:59+00'); assert w.week_no = 0, 'before the epoch counts as week 0';
  select * into w from fy._doom_week('2026-12-21 00:00+00'); assert w.week_no = 1 and w.episode = 1 and w.map = 2, 'week 1 is E1M2';
  select * into w from fy._doom_week('2027-03-28 23:30+00'); assert w.week_no = 15, 'BST: Monday 00:30 UK is the new week';
  select * into w from fy._doom_week(('2026-12-14'::date + 24 * 7)::timestamp at time zone 'Europe/London'); assert w.week_no = 24 and w.episode = 4 and w.map = 3, 'wraps after 24';

  -- Closed tables; anon and non-members get nothing.
  perform pg_temp.as_user(u_sock);
  begin perform 1 from fy.doom_run; raise exception 'should have failed: direct read';
  exception when insufficient_privilege then null; end;
  begin insert into fy.doom_run (league_id, member_id, week_start, episode, map, skill, ended, secs, kills, max_kills, items, max_items, secrets, max_secrets, score)
    values (fy._league(), ray, '2026-12-14', 4, 3, 2, 'finish', 1, 0, 0, 0, 0, 0, 0, 1); raise exception 'should have failed: direct write';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_anon();
  begin perform fy.doom_board(); raise exception 'should have failed: anon board';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
  assert fy.doom_board() is null, 'a non-member reads nothing';
  begin perform fy.record_doom_run(1, 1, 2, 'finish', 1, 1, 1, 1, 1, 1, 1, 1); raise exception 'should have failed: non-member save';
  exception when insufficient_privilege then null; end;

  -- Saving: only this week's map and skill; runs go under the caller's own name.
  perform pg_temp.as_owner();
  select * into w from fy._doom_week(now());
  perform pg_temp.as_user(u_sock);
  begin perform fy.record_doom_run(w.episode, w.map, 3, 'finish', 100, 1, 1, 1, 1, 1, 1, 10); raise exception 'should have failed: wrong skill';
  exception when others then if sqlerrm not like 'not scored%' then raise; end if; end;
  begin perform fy.record_doom_run(w.episode, w.map, 2, 'quit', 100, 1, 1, 1, 1, 1, 1, 10); raise exception 'should have failed: bad ending';
  exception when check_violation then null; end;
  -- Objective: most kills. Score = kills (the p_score sent is ignored). A tie goes to the most health left at the end (dead = 0).
  perform fy.record_doom_run(w.episode, w.map, 2, 'time', 300, 100, 203, 10, 64, 3, 11, 7777, 80);
  perform fy.record_doom_run(w.episode, w.map, 2, 'death', 100, 50, 203, 10, 64, 1, 11, 7777, 0);
  perform fy.record_doom_run(w.episode, w.map, 2, 'death', 5, 1, 203, 10, 64, 0, 11, 0, 999);   -- health is kept within 0 to 200
  perform fy.record_doom_run(w.episode, w.map, 2, 'death', 6, 1, 203, 10, 64, 0, 11, 0, -5);
  perform pg_temp.as_owner();
  assert (select score from fy.doom_run where kills = 100 and secs = 300) = 100, 'score is the kills, whatever the page sent';
  assert (select max(health) from fy.doom_run where secs = 5) = 200 and (select min(health) from fy.doom_run where secs = 6) = 0, 'health clamped';
  perform pg_temp.as_user(u_pants);
  perform fy.record_doom_run(w.episode, w.map, 2, 'finish', 250, 100, 203, 10, 64, 0, 11, 0, 100);
  perform pg_temp.as_user(u_ray);
  perform fy.record_doom_run(w.episode, w.map, 2, 'death', 200, 100, 203, 10, 64, 0, 11, 0, 0);

  -- Same kills all round: most health left leads (100, then 80), the one who died is last (0).
  b := fy.doom_board();
  assert jsonb_array_length(b->'weekly') = 3, 'three on the week';
  assert (b->'weekly'->0->>'member_id')::uuid = (select id from fy.member where user_id = u_pants) and (b->'weekly'->0->>'health')::int = 100, 'most health leads';
  assert (b->'weekly'->1->>'runs')::int = 4 and (b->'weekly'->1->>'score')::int = 100 and (b->'weekly'->1->>'health')::int = 80, 'best run kept, runs counted';
  assert (b->'weekly'->2->>'member_id')::uuid = ray, 'dead ranks last on equal kills';
  assert (b->'monthly'->0->>'points')::int = 10 and (b->'monthly'->1->>'points')::int = 7 and (b->'monthly'->2->>'points')::int = 5, 'placement points';
  assert (b->'mine'->>'runs')::int = 1 and (b->'mine'->>'best')::int = 100, 'my runs';

  -- More kills beats everything, dead or alive.
  perform fy.record_doom_run(w.episode, w.map, 2, 'death', 400, 101, 203, 10, 64, 0, 11, 0, 0);
  b := fy.doom_board();
  assert (b->'weekly'->0->>'member_id')::uuid = ray and (b->'weekly'->0->>'score')::int = 101, 'one more kill beats a survivor';

  -- The briefing: null until someone writes one for the week's map, then it comes back with the board.
  assert b->'week' ? 'briefing' and b->'week'->>'briefing' is null, 'no briefing by default';
  perform pg_temp.as_owner();
  update fy.doom_map set briefing = 'Find the exit.' where slot = 1;
  perform pg_temp.as_user(u_ray);
  b := fy.doom_board();
  assert b->'week'->>'briefing' = 'Find the exit.', 'this week''s briefing comes back with the board';
  perform pg_temp.as_owner();
  update fy.doom_map set briefing = null where slot = 1;
  raise notice 'DOOM TESTS PASSED';
end $$;

-- ---- Doom in the league (doom-league.sql) ----
do $$
declare w record; ray uuid; sock uuid; pants uuid; ev uuid; n int; o0 numeric; lg uuid; shut timestamptz;
        u_sock constant uuid := '00000000-0000-0000-0000-000000000002';
begin
  perform pg_temp.as_owner();
  lg := fy._league();
  select id into ray from fy.member where user_id = '00000000-0000-0000-0000-000000000001';
  select id into sock from fy.member where user_id = u_sock;
  select id into pants from fy.member where user_id = '00000000-0000-0000-0000-000000000003';
  assert exists (select 1 from fy.event_type where key = 'doom' and overall_weight = 0), 'doom event type, weight 0';
  select coalesce(sum(points), 0) into o0 from fy.v_overall;
  select * into w from fy._doom_week(now());   -- the Doom tests above left runs in this week: RAY 1st, Pants 2nd, Sock 3rd
  shut := w.ends_at + make_interval(secs => (fy._doom_cfg()->>'limit_secs')::int + 600);

  -- Not before the week is over, and not inside the late-run window.
  assert fy._post_doom_weeks(lg, w.ends_at - interval '1 minute') = 0, 'week in play: nothing posted';
  assert fy._post_doom_weeks(lg, shut - interval '1 second') = 0, 'late-run window open: nothing posted';
  assert not exists (select 1 from fy.event where type_key = 'doom'), 'no doom event yet';

  -- Window shut: one event, placement points as on the monthly board.
  assert fy._post_doom_weeks(lg, shut) = 1, 'one week posted';
  select event_id into ev from fy.doom_week_posted where league_id = lg and week_no = w.week_no;
  assert ev is not null and (select type_key from fy.event where id = ev) = 'doom', 'event recorded';
  assert (select points from fy.score_entry where event_id = ev and member_id = ray) = 10, 'RAY 10';
  assert (select points from fy.score_entry where event_id = ev and member_id = pants) = 7, 'Pants 7';
  assert (select points from fy.score_entry where event_id = ev and member_id = sock) = 5, 'Sock 5';
  assert (select points from fy.v_standings where type_key = 'doom' and member_id = ray) = 10, 'standings show Doom';
  assert (select coalesce(sum(points), 0) from fy.v_overall) = o0, 'overall untouched (weight 0)';
  assert not exists (select 1 from fy.iou where event_id = ev), 'no IOUs';
  assert (select count(*) from fy.doom_week_posted where league_id = lg) = w.week_no + 1, 'empty earlier weeks marked, not posted';

  -- Never twice: again, much later, and after a void.
  assert fy._post_doom_weeks(lg, shut + interval '1 day') = 0, 'second call posts nothing';
  perform fy._void_event(ev, 'test');
  assert fy._post_doom_weeks(lg, shut + interval '2 days') = 0, 'a voided week is not reposted';
  assert (select points from fy.v_standings where type_key = 'doom' and member_id = ray) = 0, 'void takes the points back';
  select count(*) into n from fy.event where type_key = 'doom'; assert n = 1, 'one doom event in all';

  -- Closed table; only members may trigger posting.
  perform pg_temp.as_user(u_sock);
  begin perform 1 from fy.doom_week_posted; raise exception 'should have failed: direct read';
  exception when insufficient_privilege then null; end;
  begin perform fy._post_doom_weeks(lg, now() + interval '30 days'); raise exception 'should have failed: private function';
  exception when insufficient_privilege then null; end;
  perform fy.post_doom_weeks();
  perform pg_temp.as_anon();
  begin perform fy.post_doom_weeks(); raise exception 'should have failed: anon';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
  begin perform fy.post_doom_weeks(); raise exception 'should have failed: non-member';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_owner();
  raise notice 'DOOM LEAGUE TESTS PASSED';
end $$;
