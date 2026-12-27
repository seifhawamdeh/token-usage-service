-- Gemini CLI counts cached tokens inside input, so they were charged twice: at
-- the input price and at the cache price. Take them out of input for rows whose
-- source files may no longer exist to be re-parsed. The condition on the total
-- is only true for uncorrected rows, so nothing is subtracted twice.
UPDATE burn_snapshots
SET tokens_input = tokens_input - tokens_cache_read
WHERE vendor = 'gemini'
  AND tokens_cache_read > 0
  AND tokens_input >= tokens_cache_read
  AND tokens_total = tokens_input + COALESCE(tokens_output, 0) + COALESCE(tokens_reasoning, 0);

UPDATE burn_usage_ledger
SET delta_tokens_input = delta_tokens_input - COALESCE(delta_tokens_cache_read, 0),
    total_tokens_input = total_tokens_input - total_tokens_cache_read
WHERE vendor = 'gemini'
  AND total_tokens_cache_read > 0
  AND total_tokens_input >= total_tokens_cache_read
  AND total_tokens_total = total_tokens_input + COALESCE(total_tokens_output, 0) + COALESCE(total_tokens_reasoning, 0);
