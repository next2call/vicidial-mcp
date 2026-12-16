import { z } from 'zod';

const str = (min, max) => z.string().min(min).max(max);
const digits = (min, max) => z.string().regex(new RegExp(`^\\d{${min},${max}}$`), `must be ${min}-${max} digits`);
const YN = z.enum(['Y', 'N']);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD');
const datetime = z.string().regex(/^\d{4}-\d{2}-\d{2}[ +]\d{2}:\d{2}:\d{2}$/, 'must be YYYY-MM-DD HH:MM:SS');
const blankable = (schema) => z.union([schema, z.literal('--BLANK--')]);

const agent_user = str(2, 20).describe('Agent user ID');
const campaign_id = str(2, 8).describe('Campaign ID');
const list_id = digits(2, 14).describe('List ID');
const lead_id = digits(1, 10).describe('Lead ID');
const output = {
  stage: z.enum(['csv', 'tab', 'json', 'pipe']).optional().describe('Output format, default pipe'),
  header: z.enum(['YES', 'NO']).optional().describe('Include a header row, default YES'),
};
const confirm = {
  confirm: z.enum(['YES']).optional().describe('Set to YES only after the user explicitly confirmed this exact action in chat'),
};
const customFields = {
  custom_field_values: z
    .record(z.string(), z.string())
    .optional()
    .describe('Custom field values keyed by field label, used when custom_fields=Y'),
};

const leadInfo = {
  vendor_lead_code: str(1, 20),
  source_id: str(1, 50),
  gmt_offset_now: z.string(),
  title: str(1, 4),
  first_name: str(1, 30),
  middle_initial: str(1, 1),
  last_name: str(1, 30),
  address1: str(1, 100),
  address2: str(1, 100),
  address3: str(1, 100),
  city: str(1, 50),
  state: str(2, 2),
  province: str(1, 50),
  postal_code: str(1, 10),
  country_code: str(3, 3),
  gender: z.enum(['U', 'M', 'F']),
  date_of_birth: date,
  alt_phone: str(1, 12),
  email: str(1, 70),
  security_phrase: str(1, 100),
  comments: str(1, 255),
  rank: digits(1, 5),
  owner: str(1, 20),
};

const leadEditable = {
  ...leadInfo,
  user_field: str(1, 20).describe('Updates the lead user field'),
  list_id_field: digits(3, 12).describe('Moves the lead to this list ID'),
  status: z.string().regex(/^[A-Za-z0-9]{1,6}$/, 'must be 1-6 letters or digits'),
  called_count: digits(1, 9),
  phone_code: digits(1, 4),
};

const allOptional = (shape, allowBlank = false) =>
  Object.fromEntries(
    Object.entries(shape).map(([key, schema]) => [key, (allowBlank ? blankable(schema) : schema).optional()])
  );

const callbackFields = {
  callback_status: str(1, 6).optional(),
  callback_datetime: z.string().optional().describe('YYYY-MM-DD HH:MM:SS, NOW, or xDAYS like 3DAYS'),
  callback_type: z.enum(['USERONLY', 'ANYONE']).optional(),
  callback_user: str(1, 20).optional(),
  callback_comments: str(1, 255).optional(),
};

const hopperFields = {
  add_to_hopper: YN.optional(),
  hopper_priority: z.number().int().min(-99).max(99).optional(),
  hopper_local_call_time_check: YN.optional(),
};

const phoneEditable = {
  dialplan_number: digits(1, 20),
  voicemail_id: digits(1, 10),
  phone_login: str(1, 20),
  phone_pass: str(1, 100),
  protocol: z.enum(['IAX2', 'SIP', 'PJSIP', 'Zap', 'EXTERNAL']),
  registration_password: str(1, 100),
  phone_full_name: str(1, 50),
  local_gmt: z.string().describe('Timezone offset like -5.00 or 5.50'),
  outbound_cid: digits(1, 20),
};

const phoneExtras = {
  phone_context: z.string().optional(),
  email: str(1, 100).optional(),
  admin_user_group: z.string().optional(),
  is_webphone: z.enum(['Y', 'N', 'Y_API_LAUNCH']).optional(),
  webphone_auto_answer: YN.optional(),
  use_external_server_ip: YN.optional(),
  template_id: str(1, 15).optional(),
  on_hook_agent: YN.optional(),
};

const userOptional = {
  phone_login: str(1, 20).optional(),
  phone_pass: str(1, 20).optional(),
  hotkeys_active: z.enum(['0', '1']).optional(),
  voicemail_id: digits(1, 10).optional(),
  email: str(1, 100).optional(),
  custom_one: str(1, 100).optional(),
  custom_two: str(1, 100).optional(),
  custom_three: str(1, 100).optional(),
  custom_four: str(1, 100).optional(),
  custom_five: str(1, 100).optional(),
  wrapup_seconds_override: z.number().int().min(-1).max(9999).optional(),
  in_groups: z.string().optional().describe('Pipe-delimited in-groups, e.g. SALESLINE|SUPPORT'),
};

const listEditable = {
  list_description: z.string().max(255).optional().describe('Up to 255 characters, --BLANK-- to empty'),
  active: YN.optional(),
  outbound_cid: digits(6, 20).optional(),
  script: str(1, 10).optional(),
  am_message: str(2, 100).optional(),
  drop_inbound_group: str(1, 10).optional(),
  web_form_address: str(6, 100).optional(),
  web_form_address_two: str(6, 100).optional(),
  web_form_address_three: str(6, 100).optional(),
  reset_time: z.string().regex(/^\d{4}(-\d{4})*$/, 'groups of 4-digit 24h times like 0900-1700').optional(),
  tz_method: z.enum(['COUNTRY_AND_AREA_CODE', 'POSTAL_CODE', 'NANPA_PREFIX', 'OWNER_TIME_ZONE_CODE']).optional(),
  local_call_time: z.string().optional().describe('Valid call time ID or campaign'),
  expiration_date: date.optional(),
  xferconf_one: str(1, 50).optional(),
  xferconf_two: str(1, 50).optional(),
  xferconf_three: str(1, 50).optional(),
  xferconf_four: str(1, 50).optional(),
  xferconf_five: str(1, 50).optional(),
  custom_fields_copy: digits(2, 14).optional().describe('List ID to copy custom fields from'),
  custom_copy_method: z.enum(['APPEND', 'UPDATE', 'REPLACE']).optional().describe('APPEND is the only fully safe method'),
};

const didEditable = {
  did_description: str(6, 50).optional(),
  active: YN.optional(),
  did_route: z.enum(['EXTEN', 'VOICEMAIL', 'AGENT', 'PHONE', 'IN_GROUP', 'CALLMENU', 'VMAIL_NO_INST']).optional(),
  record_call: z.enum(['Y', 'N', 'Y_QUEUESTOP']).optional(),
  extension: str(1, 50).optional(),
  exten_context: str(1, 50).optional(),
  voicemail_ext: digits(1, 10).optional(),
  phone_extension: str(1, 100).optional(),
  server_ip: z.string().regex(/^[\d.]{7,15}$/).optional(),
  group: z.string().optional().describe('Valid in-group ID'),
  menu_id: z.string().optional().describe('Valid call menu ID'),
  filter_clean_cid_number: str(1, 20).optional(),
  call_handle_method: str(3, 20).optional(),
  agent_search_method: z.enum(['LO', 'LB', 'SO']).optional(),
  list_id: digits(3, 12).optional(),
  entry_list_id: digits(1, 12).optional(),
  campaign_id: str(1, 8).optional(),
  phone_code: digits(1, 10).optional(),
};

const TOOLS = [
  // System
  { fn: 'version', area: 'System', desc: 'Show VICIdial API version, build, date/time and timezone. Use to test the API connection.', schema: {} },
  { fn: 'server_refresh', area: 'System', desc: 'Force a conf file refresh on all telco servers in the cluster. Affects the live system.', schema: { ...confirm }, fixed: { stage: 'REFRESH' }, danger: () => true },
  { fn: 'sounds_list', area: 'System', desc: 'List audio files in the audio store.', schema: { stage: z.enum(['date', 'size', 'name']).optional().describe('Sort order') }, fixed: { format: 'tab' } },
  { fn: 'moh_list', area: 'System', desc: 'List music on hold classes.', schema: {}, fixed: { format: 'selectframe' } },
  { fn: 'vm_list', area: 'System', desc: 'List voicemail boxes.', schema: {}, fixed: { format: 'selectframe' } },

  // Users and agents
  { fn: 'users_list', area: 'Users', desc: 'List all users (user, full_name, user_group, user_level, active, email).', schema: { agent_user: agent_user.optional(), ...output }, defaults: { header: 'YES' } },
  { fn: 'user_details', area: 'Users', desc: 'Show details of one user.', schema: { agent_user, ...output }, defaults: { header: 'YES' } },
  {
    fn: 'add_user',
    area: 'Users',
    desc: 'Create a new user. All 5 main fields are required; ask the user for any that are missing. Use AUTOGENERATED as agent_user to auto-create an ID.',
    schema: {
      agent_user: str(2, 20).describe('New user ID, or AUTOGENERATED'),
      agent_pass: str(1, 20),
      agent_user_level: z.number().int().min(1).max(9).describe('1 to 9, agents are usually 1'),
      agent_full_name: str(1, 50),
      agent_user_group: str(1, 20).describe('Must be an existing user group'),
      ...userOptional,
      agent_choose_ingroups: z.enum(['0', '1']).optional(),
      agent_choose_blended: z.enum(['0', '1']).optional(),
      closer_default_blended: z.enum(['0', '1']).optional(),
    },
  },
  {
    fn: 'copy_user',
    area: 'Users',
    desc: 'Create a new user by copying all settings of an existing user.',
    schema: { agent_user: str(2, 20).describe('New user ID, or AUTOGENERATED'), agent_pass: str(1, 20), agent_full_name: str(1, 50), source_user: str(2, 20).describe('Existing user ID to copy') },
  },
  {
    fn: 'update_user',
    area: 'Users',
    desc: 'Update an existing user: password, level, group, name, active Y/N, phone, ranks/grades, in-groups, or reset password by email.',
    schema: {
      agent_user,
      agent_pass: str(1, 20).optional(),
      agent_user_level: z.number().int().min(1).max(9).optional(),
      agent_full_name: str(1, 50).optional(),
      agent_user_group: str(1, 20).optional(),
      ...userOptional,
      active: YN.optional().describe('N deactivates the user'),
      campaign_rank: z.number().int().min(-9).max(9).optional(),
      campaign_grade: z.number().int().min(1).max(10).optional(),
      ingroup_rank: z.number().int().min(-9).max(9).optional(),
      ingroup_grade: z.number().int().min(1).max(10).optional(),
      camp_rg_only: z.enum(['0', '1']).optional(),
      campaign_id: campaign_id.optional(),
      ingrp_rg_only: z.enum(['0', '1']).optional(),
      group_id: z.string().optional(),
      reset_password: z.number().int().min(0).optional().describe('0 or 8+, resets to a random password of this length and emails it'),
    },
  },
  { fn: 'update_remote_agent', area: 'Users', desc: 'Update a remote agent: status, campaign, number of lines.', schema: { agent_user, status: z.enum(['ACTIVE', 'INACTIVE']).optional(), campaign_id: str(1, 8).optional(), number_of_lines: digits(1, 20).optional() } },
  { fn: 'agent_campaigns', area: 'Users', desc: 'Show campaigns and in-groups a user is allowed to use.', schema: { agent_user, campaign_id: campaign_id.optional(), ignore_agentdirect: YN.optional(), ...output }, defaults: { header: 'YES' } },

  // Real-time
  { fn: 'logged_in_agents', area: 'Real-time', desc: 'List agents currently logged in, with status, campaign and calls today.', schema: { campaigns: z.string().optional().describe('Pipe-delimited, e.g. TESTCAMP|INBOUND'), user_groups: z.string().optional().describe('Pipe-delimited'), show_sub_status: z.enum(['YES', 'NO']).optional(), ...output }, defaults: { header: 'YES' } },
  { fn: 'agent_status', area: 'Real-time', desc: 'Real-time status of one agent (INCALL, PAUSED, READY, pause code, lead, phone).', schema: { agent_user, include_ip: z.enum(['YES', 'NO']).optional(), ...output }, defaults: { header: 'YES' } },
  { fn: 'user_group_status', area: 'Real-time', desc: 'Real-time status of user groups: calls waiting, agents logged in, in calls, paused.', schema: { user_groups: z.string().min(1).describe('Pipe-delimited, e.g. ADMIN|AGENTS'), ...output }, defaults: { header: 'YES' } },
  { fn: 'in_group_status', area: 'Real-time', desc: 'Real-time status of inbound groups.', schema: { in_groups: z.string().min(1).describe('Pipe-delimited, e.g. SALESLINE|SUPPORT'), ...output }, defaults: { header: 'YES' } },
  { fn: 'agent_ingroup_info', area: 'Real-time', desc: 'In-group and outbound auto-dial info for a logged-in agent.', schema: { agent_user }, fixed: { stage: 'text' } },
  {
    fn: 'agent_ingroup_availability',
    area: 'Real-time',
    desc: 'Count of agents available to take calls per in-group. Give in_groups or queue_groups.',
    schema: { in_groups: z.string().optional().describe('Comma-delimited'), queue_groups: z.string().optional().describe('Comma-delimited'), display_field: z.string().optional() },
    check: (a) => (!a.in_groups && !a.queue_groups ? 'in_groups or queue_groups is required' : null),
  },
  {
    fn: 'blind_monitor',
    area: 'Real-time',
    desc: 'Call a phone and place it into an agent session to listen (MONITOR) or talk (BARGE).',
    schema: { phone_login: z.string().regex(/^[A-Za-z0-9]+$/), session_id: digits(7, 7), server_ip: z.string().regex(/^[\d.]{7,15}$/), stage: z.enum(['MONITOR', 'BARGE', 'BARGESWAP']).optional(), ...confirm },
    danger: () => true,
  },

  // Campaigns
  { fn: 'campaigns_list', area: 'Campaigns', desc: 'List all campaigns (or one) with name, active, dial method, dial level and more.', schema: { campaign_id: campaign_id.optional(), ...output }, defaults: { header: 'YES' } },
  {
    fn: 'update_campaign',
    area: 'Campaigns',
    desc: 'Update campaign settings: name, active, dial level, dial method, hopper, list order, CID, dial statuses, URLs. Note: the API cannot create campaigns.',
    schema: {
      campaign_id,
      campaign_name: str(6, 40).optional(),
      active: YN.optional(),
      auto_dial_level: z.string().optional().describe('e.g. 1.0, 3.0'),
      adaptive_maximum_level: z.string().optional(),
      campaign_vdad_exten: str(3, 20).optional(),
      hopper_level: z.number().int().min(1).max(2000).optional(),
      reset_hopper: YN.optional(),
      dial_method: z.enum(['MANUAL', 'RATIO', 'INBOUND_MAN', 'ADAPT_AVERAGE', 'ADAPT_HARD_LIMIT', 'ADAPT_TAPERED', 'ADAPT_PERCENTMAX']).optional(),
      dial_timeout: z.number().int().min(1).max(120).optional(),
      list_order: z.string().optional().describe('Proper case, e.g. DOWN, UP, DOWN COUNT'),
      list_order_randomize: YN.optional(),
      list_order_secondary: z.string().optional().describe('e.g. LEAD_ASCEND, CALLTIME_DESCEND'),
      outbound_cid: digits(1, 20).optional(),
      dial_status_add: str(1, 6).optional(),
      dial_status_remove: str(1, 6).optional(),
      lead_filter_id: z.string().optional().describe('Valid filter or ---NONE---'),
      xferconf_one: str(1, 50).optional(),
      xferconf_two: str(1, 50).optional(),
      xferconf_three: str(1, 50).optional(),
      xferconf_four: str(1, 50).optional(),
      xferconf_five: str(1, 50).optional(),
      dispo_call_url: z.string().optional(),
      webform_one: z.string().optional(),
      webform_two: z.string().optional(),
      webform_three: z.string().optional(),
    },
  },
  { fn: 'hopper_list', area: 'Campaigns', desc: 'List leads currently in the hopper for a campaign.', schema: { campaign_id, ...output }, defaults: { header: 'YES' } },
  { fn: 'hopper_bulk_insert', area: 'Campaigns', desc: 'Add up to 1000 lead IDs into the hopper of their campaigns.', schema: { lead_ids: z.string().regex(/^\d{1,9}(,\d{1,9})*$/).describe('Comma-separated lead IDs'), hopper_priority: z.number().int().min(-99).max(99).optional(), hopper_local_call_time_check: YN.optional() } },
  {
    fn: 'update_alt_url',
    area: 'Campaigns',
    desc: 'List, add or update alternate dispo/start/addlead/noagent URLs for a campaign. alt_url_id: number, NEW or LIST.',
    schema: {
      campaign_id,
      entry_type: z.enum(['campaign']).default('campaign'),
      url_type: z.enum(['dispo', 'start', 'addlead', 'noagent']),
      alt_url_id: z.string().regex(/^(\d+|NEW|LIST)$/).optional(),
      active: YN.optional(),
      url_rank: digits(1, 5).optional(),
      url_statuses: z.string().optional(),
      url_description: z.string().optional(),
      url_lists: z.string().optional(),
      url_call_length: digits(1, 6).optional(),
      url_address: z.string().optional(),
      ...output,
    },
  },
  {
    fn: 'update_presets',
    area: 'Campaigns',
    desc: 'List, add, update or delete campaign transfer presets.',
    schema: {
      campaign_id,
      action: z.enum(['UPDATE', 'NEW', 'DELETE', 'LIST']).optional(),
      preset_name: z.string().optional(),
      preset_hide_number: YN.optional(),
      preset_number: digits(1, 50).optional(),
      preset_dtmf: z.string().regex(/^([0-9PSQ]+|--BLANK--)$/).optional(),
      ...output,
      ...confirm,
    },
    danger: (a) => a.action === 'DELETE',
  },
  {
    fn: 'update_cid_group_entry',
    area: 'Campaigns',
    desc: 'Show (INFO), add, update or delete CID Group entries by areacode or state.',
    schema: {
      cid_group_id: str(2, 20),
      areacode: z.string().describe('Areacode like 312, state like FL, NONE or ---ALL---'),
      stage: z.enum(['UPDATE', 'ADD', 'DELETE', 'INFO']),
      outbound_cid: z.string().optional().describe('1-20 digits or ---ALL---'),
      cid_description: str(6, 50).optional(),
      active: YN.optional(),
      ...confirm,
    },
    danger: (a) => a.stage === 'DELETE',
  },

  // Lists
  { fn: 'list_info', area: 'Lists', desc: 'Summary of a list, optionally with lead counts and dialable count.', schema: { list_id, leads_counts: YN.optional(), dialable_count: YN.optional(), archived_lead: YN.optional(), ...output }, defaults: { header: 'YES' } },
  { fn: 'list_custom_fields', area: 'Lists', desc: 'Show custom fields of a list, or ---ALL--- lists.', schema: { list_id: z.string().regex(/^(\d{2,14}|---ALL---)$/), custom_order: z.enum(['table_order', 'alpha_up', 'alpha_down']).optional(), ...output }, defaults: { header: 'YES' } },
  { fn: 'add_list', area: 'Lists', desc: 'Create a new list in an existing campaign.', schema: { list_id, list_name: str(2, 30), campaign_id, ...listEditable } },
  {
    fn: 'update_list',
    area: 'Lists',
    desc: 'Update list settings, reset leads, move to another campaign, delete list or its leads, or add/update/delete custom fields.',
    schema: {
      list_id,
      list_name: str(6, 30).optional(),
      campaign_id: campaign_id.optional(),
      ...listEditable,
      insert_if_not_found: YN.optional(),
      reset_list: YN.optional(),
      delete_list: YN.optional(),
      delete_leads: YN.optional(),
      archived_lead: YN.optional(),
      custom_fields_add: YN.optional(),
      custom_fields_update: YN.optional(),
      custom_fields_delete: YN.optional(),
      field_label: z.string().regex(/^\w+$/).optional(),
      field_name: z.string().optional(),
      field_size: z.string().optional(),
      field_type: z.string().optional().describe('TEXT, SELECT, AREA, etc.'),
      field_rank: z.string().optional(),
      field_order: z.string().optional(),
      field_rerank: z.enum(['YES', 'NO']).optional(),
      field_max: z.string().optional(),
      field_default: z.string().optional(),
      field_options: z.string().optional(),
      field_duplicate: YN.optional(),
      field_description: z.string().optional(),
      field_help: z.string().optional(),
      field_required: YN.optional(),
      multi_position: z.enum(['HORIZONTAL', 'VERTICAL']).optional(),
      name_position: z.enum(['TOP', 'LEFT']).optional(),
      ...confirm,
    },
    danger: (a) =>
      a.delete_list === 'Y' || a.delete_leads === 'Y' || a.reset_list === 'Y' || a.custom_fields_delete === 'Y' || a.custom_copy_method === 'REPLACE',
  },

  // Leads
  {
    fn: 'add_lead',
    area: 'Leads',
    desc: 'Add a new lead to a list, with optional DNC/duplicate checks, hopper insert and scheduled callback.',
    schema: {
      phone_number: digits(6, 16),
      list_id: digits(3, 12),
      phone_code: digits(1, 4).optional().describe('Country code, default 1'),
      ...allOptional(leadInfo),
      multi_alt_phones: str(5, 1024).optional().describe('Format: 7275551212_1_work!7275551213_1_home'),
      dnc_check: z.enum(['Y', 'N', 'AREACODE']).optional(),
      campaign_dnc_check: z.enum(['Y', 'N', 'AREACODE']).optional(),
      campaign_id: campaign_id.optional().describe('Required for campaign_dnc_check or callbacks'),
      ...hopperFields,
      duplicate_check: z.string().optional().describe('e.g. DUPLIST, DUPCAMP, DUPSYS, DUPSYS90DAY, combine with -'),
      usacan_prefix_check: YN.optional(),
      usacan_areacode_check: YN.optional(),
      nanpa_ac_prefix_check: YN.optional(),
      tz_method: z.enum(['POSTAL', 'TZCODE', 'NANPA']).optional(),
      callback: YN.optional(),
      ...callbackFields,
      lookup_state: YN.optional(),
      list_exists_check: YN.optional(),
      custom_fields: YN.optional(),
      ...customFields,
    },
    defaults: { list_exists_check: 'Y' },
  },
  {
    fn: 'update_lead',
    area: 'Leads',
    desc: 'Update, find (no_update=Y), delete, reset, schedule callback, or add/remove a lead from the hopper. Match by lead_id, vendor_lead_code or phone_number.',
    schema: {
      lead_id: digits(1, 9).optional(),
      phone_number: digits(6, 16).optional(),
      search_method: z
        .enum(['LEAD_ID', 'VENDOR_LEAD_CODE', 'PHONE_NUMBER', 'LEAD_ID_VENDOR_LEAD_CODE', 'LEAD_ID_PHONE_NUMBER', 'VENDOR_LEAD_CODE_PHONE_NUMBER', 'LEAD_ID_VENDOR_LEAD_CODE_PHONE_NUMBER'])
        .optional(),
      search_location: z.enum(['LIST', 'CAMPAIGN', 'SYSTEM']).optional(),
      list_id: digits(3, 12).optional(),
      insert_if_not_found: YN.optional(),
      records: digits(1, 6).optional(),
      no_update: YN.optional().describe('Y only checks whether the lead exists'),
      delete_lead: YN.optional(),
      delete_cf_data: YN.optional(),
      reset_lead: YN.optional(),
      callback: z.enum(['Y', 'N', 'REMOVE']).optional(),
      ...callbackFields,
      campaign_id: campaign_id.optional(),
      update_phone_number: YN.optional(),
      remove_from_hopper: YN.optional(),
      ...hopperFields,
      list_exists_check: YN.optional(),
      archived_lead: YN.optional(),
      custom_fields: YN.optional(),
      ...allOptional(leadEditable, true),
      ...customFields,
      ...confirm,
    },
    check: (a) => (!a.lead_id && !a.vendor_lead_code && !a.phone_number ? 'lead_id, vendor_lead_code or phone_number is required' : null),
    danger: (a) => a.delete_lead === 'Y' || a.delete_cf_data === 'Y',
  },
  {
    fn: 'batch_update_lead',
    area: 'Leads',
    desc: 'Update many leads at once with the same field values.',
    schema: { lead_ids: z.string().regex(/^\d{1,9}(,\d{1,9})*$/).describe('Comma-separated lead IDs'), list_exists_check: YN.optional(), reset_lead: YN.optional(), records: digits(1, 6).optional(), archived_lead: YN.optional(), ...allOptional(leadEditable, true), ...confirm },
    danger: () => true,
  },
  { fn: 'lead_all_info', area: 'Leads', desc: 'All data of a lead by lead_id or phone_number, optionally with custom fields.', schema: { lead_id: lead_id.optional(), phone_number: digits(6, 19).optional(), custom_fields: YN.optional(), force_entry_list_id: digits(3, 12).optional(), archived_lead: YN.optional(), ...output }, defaults: { header: 'YES' }, check: (a) => (!a.lead_id && !a.phone_number ? 'lead_id or phone_number is required' : null) },
  { fn: 'lead_field_info', area: 'Leads', desc: 'Value of one field of a lead.', schema: { lead_id, field_name: z.string().min(1), custom_fields: YN.optional(), list_id: digits(3, 14).optional(), archived_lead: YN.optional() } },
  { fn: 'lead_search', area: 'Leads', desc: 'Find lead IDs by one or more phone numbers.', schema: { phone_number: z.string().regex(/^\d{6,19}(,\d{6,19})*$/).describe('Comma-separated'), records: digits(1, 6).optional(), archived_lead: YN.optional(), header: z.enum(['YES', 'NO']).optional() }, defaults: { header: 'YES' } },
  { fn: 'lead_status_search', area: 'Leads', desc: 'All leads with a given status called on a given date (max 2000).', schema: { status: str(1, 6), date, custom_fields: YN.optional(), list_id: digits(3, 14).optional(), archived_lead: YN.optional() } },
  { fn: 'lead_callback_info', area: 'Leads', desc: 'Scheduled callbacks of a lead.', schema: { lead_id, search_location: z.enum(['CURRENT', 'ARCHIVE', 'ALL']).optional(), ...output }, defaults: { header: 'YES' } },
  { fn: 'lead_dearchive', area: 'Leads', desc: 'Move a lead from the archive back to active leads.', schema: { lead_id } },
  { fn: 'ccc_lead_info', area: 'Leads', desc: 'Lead data for a cross-cluster call.', schema: { call_id: str(16, 40), ...output }, defaults: { header: 'YES' } },
  {
    fn: 'check_phone_number',
    area: 'Leads',
    desc: 'Check if a phone number is valid and dialable now, with DNC and timezone checks.',
    schema: {
      phone_number: digits(6, 16),
      local_call_time: z.string().min(1).describe('Valid call time ID, e.g. 9am-9pm'),
      phone_code: digits(1, 4).optional(),
      postal_code: z.string().optional(),
      state: str(2, 2).optional(),
      owner: z.string().optional(),
      dnc_check: z.enum(['Y', 'N', 'AREACODE']).optional(),
      campaign_dnc_check: z.enum(['Y', 'N', 'AREACODE']).optional(),
      campaign_id: campaign_id.optional(),
      usacan_prefix_check: YN.optional(),
      usacan_areacode_check: YN.optional(),
      nanpa_ac_prefix_check: YN.optional(),
      tz_method: z.string().optional().describe('POSTAL, TZCODE, NANPA, AREACODE or combined'),
    },
  },

  // DNC and filters
  { fn: 'add_dnc_phone', area: 'DNC', desc: 'Add a phone number to a campaign DNC list or SYSTEM_INTERNAL.', schema: { phone_number: str(6, 20), campaign_id: str(2, 30).describe('Campaign ID or SYSTEM_INTERNAL') } },
  { fn: 'delete_dnc_phone', area: 'DNC', desc: 'Remove a phone number from a DNC list.', schema: { phone_number: str(6, 20), campaign_id: str(2, 30).describe('Campaign ID or SYSTEM_INTERNAL'), ...confirm }, danger: () => true },
  { fn: 'add_fpg_phone', area: 'DNC', desc: 'Add a phone number to a Filter Phone Group.', schema: { phone_number: str(6, 20), group: str(2, 30) } },
  { fn: 'delete_fpg_phone', area: 'DNC', desc: 'Remove a phone number from a Filter Phone Group.', schema: { phone_number: str(6, 20), group: str(2, 30), ...confirm }, danger: () => true },

  // Phones
  { fn: 'add_phone', area: 'Phones', desc: 'Create a phone (extension). All main fields are required; ask for missing ones.', schema: { extension: str(2, 100), server_ip: z.string().regex(/^[\d.]{7,15}$/), ...phoneEditable, ...phoneExtras } },
  {
    fn: 'copy_phone',
    area: 'Phones',
    desc: 'Create a phone by copying an existing phone.',
    schema: {
      extension: str(2, 100),
      dialplan_number: digits(1, 20),
      voicemail_id: digits(1, 10),
      phone_login: str(1, 20),
      server_ip: z.string().regex(/^[\d.]{7,15}$/),
      phone_full_name: str(1, 50),
      outbound_cid: digits(1, 20),
      source_extension: z.string().min(1),
      source_server_ip: z.string().regex(/^[\d.]{7,15}$/),
      phone_pass: str(1, 100).optional(),
      registration_password: str(1, 100).optional(),
    },
  },
  {
    fn: 'update_phone',
    area: 'Phones',
    desc: 'Update or delete an existing phone.',
    schema: {
      extension: str(2, 100),
      server_ip: z.string().regex(/^[\d.]{7,15}$/),
      ...allOptional(phoneEditable),
      outbound_cid: digits(6, 18).optional(),
      outbound_alt_cid: z.string().optional(),
      ...phoneExtras,
      phone_ring_timeout: digits(1, 3).optional(),
      delete_vm_after_email: YN.optional(),
      delete_phone: YN.optional(),
      ...confirm,
    },
    danger: (a) => a.delete_phone === 'Y',
  },
  { fn: 'add_phone_alias', area: 'Phones', desc: 'Create a phone alias for one or more phone logins.', schema: { alias_id: str(2, 20), phone_logins: str(2, 255).describe('Comma-separated'), alias_name: str(1, 50) } },
  {
    fn: 'update_phone_alias',
    area: 'Phones',
    desc: 'Update or delete a phone alias.',
    schema: { alias_id: str(2, 20), phone_logins: str(2, 255).optional(), alias_name: str(1, 50).optional(), delete_alias: YN.optional(), ...confirm },
    danger: (a) => a.delete_alias === 'Y',
  },

  // Inbound
  { fn: 'add_did', area: 'Inbound', desc: 'Create a new inbound DID and its routing.', schema: { did_pattern: str(2, 50), ...didEditable } },
  { fn: 'copy_did', area: 'Inbound', desc: 'Create new DIDs copied from an existing DID.', schema: { source_did_pattern: str(2, 50), new_dids: str(2, 2000).describe('Comma-separated'), did_description: str(6, 50).optional() } },
  { fn: 'update_did', area: 'Inbound', desc: 'Update or delete an inbound DID.', schema: { did_pattern: str(2, 50), ...didEditable, delete_did: YN.optional(), ...confirm }, danger: (a) => a.delete_did === 'Y' },
  { fn: 'add_group_alias', area: 'Inbound', desc: 'Create a group alias (caller ID).', schema: { caller_id_number: str(6, 20), group_alias_id: str(3, 30).optional(), group_alias_name: str(3, 50).optional(), caller_id_name: str(6, 20).optional(), active: YN.optional(), admin_user_group: z.string().optional() } },

  // Reports
  { fn: 'agent_stats_export', area: 'Reports', desc: 'Agent activity statistics for a time period (calls, login, talk, pause, wait).', schema: { datetime_start: datetime, datetime_end: datetime, agent_user: agent_user.optional(), campaign_id: campaign_id.optional(), time_format: z.enum(['H', 'HF', 'M', 'S']).optional(), group_by_campaign: z.enum(['YES', 'NO']).optional(), channel: z.enum(['VOICE', 'EMAIL', 'CHAT']).optional(), ...output }, defaults: { header: 'YES' } },
  { fn: 'agent_digital_stats_export', area: 'Reports', desc: 'Agent email and chat statistics for a time period.', schema: { datetime_start: datetime, datetime_end: datetime, agent_user: agent_user.optional(), channel: z.enum(['EMAIL', 'CHAT']).optional(), sla_seconds: z.number().int().min(1).optional(), ...output }, defaults: { header: 'YES' } },
  { fn: 'call_status_stats', area: 'Reports', desc: 'Calls by campaign and in-group with hourly and status breakdowns for one day.', schema: { campaigns: z.string().min(1).describe('---ALL--- or dash-delimited IDs'), query_date: date.optional(), ingroups: z.string().optional(), statuses: z.string().optional() } },
  {
    fn: 'call_dispo_report',
    area: 'Reports',
    desc: 'Call disposition breakdown for campaigns, in-groups or DIDs over a date range. Needs API user level 9.',
    schema: { campaigns: z.string().optional(), ingroups: z.string().optional(), dids: z.string().optional(), query_date: date.optional(), end_date: date.optional(), statuses: z.string().optional(), categories: z.string().optional(), users: z.string().optional(), status_breakdown: z.enum(['0', '1']).optional(), show_percentages: z.enum(['0', '1']).optional() },
    check: (a) => (!a.campaigns && !a.ingroups && !a.dids ? 'campaigns, ingroups or dids is required' : null),
  },
  { fn: 'recording_lookup', area: 'Reports', desc: 'Find call recordings by agent and date, lead_id, uniqueid or extension.', schema: { agent_user: agent_user.optional(), lead_id: lead_id.optional(), date: date.optional(), uniqueid: z.string().optional(), extension: str(3, 100).optional(), duration: YN.optional(), ...output }, defaults: { header: 'YES' }, check: (a) => (!a.agent_user && !a.lead_id && !a.uniqueid && !a.extension ? 'agent_user, lead_id, uniqueid or extension is required' : null) },
  { fn: 'did_log_export', area: 'Reports', desc: 'All inbound calls to a DID for one day.', schema: { phone_number: str(2, 20), date, ...output }, defaults: { header: 'YES' } },
  { fn: 'phone_number_log', area: 'Reports', desc: 'Call log for one or more phone numbers.', schema: { phone_number: z.string().min(6).describe('Comma-separated'), detail: z.enum(['ALL', 'LAST']).optional(), type: z.enum(['IN', 'OUT', 'ALL']).optional(), archived_lead: YN.optional(), ...output }, defaults: { header: 'YES' } },
  { fn: 'callid_info', area: 'Reports', desc: 'Information about a call by call ID.', schema: { call_id: str(16, 40), detail: z.enum(['YES', 'NO']).optional(), ...output }, defaults: { header: 'YES', detail: 'YES' } },
  { fn: 'update_log_entry', area: 'Reports', desc: 'Change the status of a call log record.', schema: { call_id: z.string().min(1), group: z.string().min(1).describe('Campaign ID or in-group ID'), status: str(1, 6) } },
];

export const VICI_TOOL_SUMMARY = TOOLS.map(({ fn, area, desc }) => ({ name: `vici_${fn}`, area, desc }));

export function registerViciTools(server) {
  const secretKeys = new Set(['agent_pass', 'phone_pass', 'registration_password']);
  const reply = (text, isError) => ({ content: [{ type: 'text', text }], isError });

  for (const tool of TOOLS) {
    const destructive = Boolean(tool.danger);
    const readOnly = !/^(add_|update_|copy_|delete_|batch_|hopper_bulk|server_refresh|blind_monitor|lead_dearchive)/.test(tool.fn);

    server.registerTool(
      `vici_${tool.fn}`,
      {
        title: `VICIdial ${tool.area}: ${tool.fn}`,
        description: `${tool.desc} (VICIdial non-agent API function ${tool.fn})`,
        inputSchema: tool.schema,
        annotations: { readOnlyHint: readOnly, destructiveHint: destructive },
      },
      async (args) => {
        const problem = tool.check?.(args);
        if (problem) return reply(`ERROR: ${tool.fn} MISSING FIELD - ${problem}`, true);

        if (tool.danger?.(args) && args.confirm !== 'YES') {
          return reply(
            `CONFIRMATION REQUIRED: ${tool.fn} changes or deletes live data. Show the user exactly what will happen, ask them to confirm, then call again with confirm=YES.`,
            true
          );
        }

        const { confirm: _confirm, custom_field_values, ...params } = { ...tool.defaults, ...args, ...tool.fixed };
        const url = new URL(process.env.VICI_API_URL);
        url.searchParams.set('source', process.env.VICI_SOURCE || 'aibot');
        url.searchParams.set('user', process.env.VICI_API_USER);
        url.searchParams.set('pass', process.env.VICI_API_PASS);
        url.searchParams.set('function', tool.fn);
        for (const [key, value] of Object.entries({ ...params, ...custom_field_values })) {
          if (value === undefined || value === null || value === '') continue;
          url.searchParams.set(key, typeof value === 'string' && /datetime/.test(key) ? value.replace('+', ' ') : String(value));
        }

        const started = Date.now();
        let raw;
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
          raw = (await res.text()).trim();
          if (!res.ok) raw = `ERROR: HTTP ${res.status} from dialer API - ${raw.slice(0, 500)}`;
        } catch (err) {
          raw = `ERROR: could not reach the dialer API - ${err.message}`;
        }
        if (!raw) raw = 'NOTICE: the API returned an empty response';

        const isError = /^ERROR:/m.test(raw) && !/^SUCCESS:/m.test(raw);
        const safeArgs = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, secretKeys.has(k) ? '***' : v]));
        console.log(JSON.stringify({ at: new Date().toISOString(), tool: tool.fn, args: safeArgs, ok: !isError, ms: Date.now() - started, result: raw.slice(0, 300) }));

        const limit = 15000;
        const text = raw.length > limit
          ? `${raw.slice(0, limit)}\n...\nNOTICE: output truncated, showing ${limit} of ${raw.length} characters (${raw.split('\n').length} lines). Narrow the filters to see the rest.`
          : raw;
        return reply(text, isError);
      }
    );
  }
}
