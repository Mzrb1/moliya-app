'use strict';
// Delete ALL account-owned finance records, including closed workspaces and
// logical recovery copies, inside one transaction. No automatic operation calls this.
const CONFIRM='HAMMASINI OCHIR';
async function erase(db,uid,body){
 if(!body||body.confirm!==CONFIRM||String(body.telegram_id||'')!==String(uid))
  throw Error('Barcha ma’lumotlarni o‘chirish tasdiqlanmagan');
 const expected=body.workspace_count;
 if(!Number.isSafeInteger(expected)||expected<1||expected>1000)
  throw Error('Hisoblar sonini tasdiqlang');
 const q=await db.execute({sql:'SELECT COUNT(*) AS n FROM mn_workspaces WHERE uid=?',args:[String(uid)]});
 const total=Number(q.rows[0].n);
 if(total!==expected)throw Error('Hisoblar soni o‘zgargan. Avval sahifani yangilang');
 const steps=[
  {sql:'DELETE FROM mn_month_reset_budget WHERE reset_id IN (SELECT id FROM mn_month_reset_meta WHERE uid=?)',args:[uid]},
  {sql:'DELETE FROM mn_month_reset_tx WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_month_reset_meta WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_budgets WHERE workspace_id IN (SELECT id FROM mn_workspaces WHERE uid=?)',args:[uid]},
  {sql:'DELETE FROM mn_extra_categories WHERE workspace_id IN (SELECT id FROM mn_workspaces WHERE uid=?)',args:[uid]},
  {sql:'DELETE FROM mn_keyword_aliases WHERE workspace_id IN (SELECT id FROM mn_workspaces WHERE uid=?)',args:[uid]},
  {sql:'DELETE FROM mn_closed_months WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_workspace_archive WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_processed_lists WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_import_rows WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_api_ops WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_transactions WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_user_backups WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_user_profiles WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_manual_grants WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_workspaces WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_early_access WHERE uid=?',args:[uid]},
  {sql:'DELETE FROM mn_users WHERE uid=?',args:[uid]}
 ];
 // New community tables are optional in fixtures and older databases.
 const tables=await db.execute({sql:"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('mn_debts','mn_debt_payments','mn_notice_prefs','mn_notice_drafts','mn_notice_outbox','mn_workspace_allocation','mn_allocation_rules','mn_savings_confirmations','mn_savings_goals','mn_investments','mn_month_opening','mn_daily_balance_checks','mn_coach_ai_usage','mn_ai_consent','mn_ai_groq_consent','mn_ai_voice_usage','mn_ai_voice_requests','mn_pro_trial_codes','mn_pro_promos','mn_pro_promo_requests','mn_pro_checkout','mn_calendar_rules','mn_reminder_prefs','mn_reminder_sent','mn_purchase_wait','mn_strategy_plans','mn_ship_state','mn_ship_samples')"});
 const available=new Set(tables.rows.map(x=>String(x.name)));
 for(const name of ['mn_calendar_rules','mn_reminder_prefs','mn_reminder_sent','mn_purchase_wait','mn_strategy_plans','mn_ship_state','mn_ship_samples'])if(available.has(name))steps.unshift({sql:'DELETE FROM '+name+' WHERE uid=?',args:[uid]});
 for(const name of ['mn_debts','mn_debt_payments'])if(available.has(name))steps.unshift({sql:'DELETE FROM '+name+' WHERE uid=?',args:[uid]});
 for(const name of ['mn_coach_ai_usage','mn_ai_consent','mn_ai_groq_consent','mn_ai_voice_usage','mn_ai_voice_requests','mn_pro_trial_codes','mn_pro_promos','mn_pro_promo_requests'])if(available.has(name))steps.unshift({sql:'DELETE FROM '+name+' WHERE uid=?',args:[uid]});
 // Discard abandoned checkout data, retain paid receipts for refunds/disputes.
 if(available.has('mn_pro_checkout'))steps.unshift({sql:'DELETE FROM mn_pro_checkout WHERE uid=? AND NOT EXISTS(SELECT 1 FROM mn_pro_star_payments p WHERE p.payload=mn_pro_checkout.payload)',args:[uid]});
 for(const name of ['mn_allocation_rules','mn_savings_confirmations','mn_savings_goals','mn_investments','mn_month_opening','mn_daily_balance_checks'])if(available.has(name))steps.unshift({sql:'DELETE FROM '+name+' WHERE uid=?',args:[uid]});
 if(available.has('mn_workspace_allocation'))steps.unshift({sql:'DELETE FROM mn_workspace_allocation WHERE uid=?',args:[uid]});
 if(available.has('mn_notice_outbox')){
  steps.unshift({sql:'DELETE FROM mn_notice_outbox WHERE target=?',args:['u:'+uid]});
  if(available.has('mn_notice_drafts'))steps.unshift({sql:'DELETE FROM mn_notice_outbox WHERE notice_id IN (SELECT id FROM mn_notice_drafts WHERE admin_uid=?)',args:[uid]});
 }
 if(available.has('mn_notice_drafts'))steps.unshift({sql:'DELETE FROM mn_notice_drafts WHERE admin_uid=?',args:[uid]});
 if(available.has('mn_notice_prefs'))steps.unshift({sql:'DELETE FROM mn_notice_prefs WHERE uid=?',args:[uid]});
 await db.batch(steps,'write');
 return {deleted:true,deleted_workspaces:total};
}
module.exports={CONFIRM,erase};
