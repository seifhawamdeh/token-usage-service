-- Claude Code transcripts were stored without tokens_total. Fill it for rows
-- whose source files may no longer exist to be re-parsed. The aggregation
-- marker limits this to transcripts summed with message-ID dedup, whatever
-- vendor label they carry. Thinking tokens are already part of output.
UPDATE burn_snapshots
SET tokens_total = COALESCE(tokens_input, 0) + COALESCE(tokens_output, 0)
                 + COALESCE(tokens_cache_read, 0) + COALESCE(tokens_cache_write, 0)
WHERE tokens_total IS NULL
  AND usage_detail->>'aggregation' = 'sum_assistant_message_usage_deduped_by_message_id'
  AND COALESCE(tokens_input, tokens_output, tokens_cache_read, tokens_cache_write) IS NOT NULL;

UPDATE burn_usage_ledger
SET delta_tokens_total = COALESCE(delta_tokens_input, 0) + COALESCE(delta_tokens_output, 0)
                       + COALESCE(delta_tokens_cache_read, 0) + COALESCE(delta_tokens_cache_write, 0),
    total_tokens_total = COALESCE(total_tokens_input, 0) + COALESCE(total_tokens_output, 0)
                       + COALESCE(total_tokens_cache_read, 0) + COALESCE(total_tokens_cache_write, 0)
WHERE total_tokens_total IS NULL
  AND usage_detail->>'aggregation' = 'sum_assistant_message_usage_deduped_by_message_id'
  AND COALESCE(total_tokens_input, total_tokens_output, total_tokens_cache_read, total_tokens_cache_write) IS NOT NULL;
