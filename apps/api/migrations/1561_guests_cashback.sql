-- Cashback is spent like a reward but is not one somebody set up, so a redemption may stand for it.
alter table guests.redemption drop constraint redemption_reward_id_fkey;
