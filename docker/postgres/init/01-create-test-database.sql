-- Runs once, when the db volume is first initialised.
-- Integration tests use their own database so they never touch dev data.
CREATE DATABASE devflow_test;
