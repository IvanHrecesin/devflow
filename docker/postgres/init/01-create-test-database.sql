-- Runs once, when the db volume is first initialised.
-- Integration tests use their own database so they never touch dev data.
CREATE DATABASE devflow_test;

-- Test data is disposable: don't wait for each commit to be flushed to disk.
-- (Scoped to the test database; the dev database keeps full durability.)
ALTER DATABASE devflow_test SET synchronous_commit = off;
