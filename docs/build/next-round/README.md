# Offered for the round after the release

`0001-Bring-back-restores-the-food-paid-ahead-for-its-time.patch` (on round-5 at 2ba0c666, before security's bc9198af, so it needs rebasing onto it): a party brought back on the same day gets the paid food cooked again on new tickets, stock consumed once; on a later day the money goes back. Security's fix in the release gives the money back and asks staff to take the order again. Adds migration 3274.
