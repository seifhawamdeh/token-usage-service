  ## What is currently on the dashboard
                                                                                                                                      
  The dashboard (App.tsx) has 6 tabs, each consuming data from existing API endpoints (api.go):                                       
                                                                                                                                      
   Tab                             | What's shown                                                                                     
  ---------------------------------|-----------------------------------------------------------------------------------------------   
   Ledger                          | Summary stats bar, vendor breakdown, projects table, top-40 models table, latest 50 snapshots    
   Daily                           | Bar chart (rated cost/day over 45d), click-to-drill ledger entries for a day                     
   Machines                        | Machine list with source count & last sync time                                                  
   Configs                         | Remote URL → project mapping, CWD → project mapping                                              
   Duplicates                      | Detected duplicate source groups with canonical/excluded status                                  
   Workstyle                       | Counts bar, by-machine table, top commands, recent sessions, recent prompts                      
  ──────                                                                                                                              
  ## What can be added — from data already in the DB                                                                                  
                                                                                                                                      
  ### High-value, low-effort (data already available)                                                                                 
                                                                                                                                      
  1. Reasoning tokens — tokens_reasoning is tracked in burn_snapshots and burn_usage_ledger but never shown in the UI. It could go    
  in the summary bar and the models table (important for o1/o3/DeepSeek-R1 users).                                                    
  2. Provider cost vs. rated cost comparison — provider_cost_sum is returned by /api/summary but not rendered. A "provider reported   
  vs. our rated" comparison card would help validate pricing accuracy.                                                                
  3. tokens_total — stored in snapshots but not surfaced anywhere in the UI.                                                          
  4. Daily token volume chart — the bar chart only shows USD cost. A second chart (or toggle) for input+output token volume by day    
  is already in the Daily API response (tokens_input, tokens_output).                                                                 
  5. Cache efficiency metric — the summary has cache_read and cache_write. A derived cache hit ratio (cache_read / (cache_read +      
  cache_write)) card would be useful at a glance.                                                                                     
  6. Ledger: cache & reasoning deltas — the ledger table in the Daily tab shows only delta_tokens_input, delta_tokens_output,         
  delta_rated_cost_usd. The ledger DB table also has delta_tokens_cache_read, delta_tokens_cache_write, delta_tokens_reasoning        
  columns that are never fetched or displayed.                                                                                        
  7. Caveman savings detail — workstyle_caveman_savings has mode, model, output_tokens, est_saved_tokens, est_saved_usd per record,   
  but the Workstyle tab only shows a raw count. A table or chart of actual savings estimates would be much more useful.               
  8. Job events viewer — workstyle_job_events has job_id, state, detail, text per step, tracked in the DB but never rendered in the   
  UI. A job timeline view could go in Workstyle.                                                                                      
  9. models array (multi-model sessions) — the burn_snapshots.models column (array of all models used in a session) is in the view    
  but only the primary model is displayed.                                                                                            
  10. Provider/billing regime breakdown — billing_regime and model_provider are stored on every snapshot. A "by billing regime" or    
  "by model provider" breakdown doesn't exist.                                                                                        
                                                                                                                                      
  ### Medium-effort (needs new API endpoints)                                                                                         
                                                                                                                                      
  11. Cost projection / burn rate — Given the daily ledger, a simple 7-day rolling average with a monthly projection would be very    
  useful.                                                                                                                             
  12. Hourly heatmap — The ledger has occurred_at with full timestamps. An hour-of-day × day-of-week heatmap (like GitHub             
  contribution graph) would visualize when AI tools are being used.                                                                   
  13. Per-project daily trend — The daily chart is global. A per-project time series (or stacked bar) would require a new GROUP BY    
  project, day query.                                                                                                                 
  14. Snapshot search / filter by date range — The snapshots table is capped at 50 with no date-range filter in the UI. A date-       
  range picker would need a new query param in /api/snapshots.                                                                        
  15. Ingest run history — burn_ingest_runs has a full history of every run but only the latest run is exposed. An ingest run         
  history table (scanned/upserted/errors over time) would help debug pipeline issues.                                                 
  ──────                                                                                                                              
  Want me to implement any of these? The easiest wins would be reasoning tokens in the summary bar (#1), provider cost comparison     
  (#2), and daily token volume chart (#4) — all zero backend changes needed.        
