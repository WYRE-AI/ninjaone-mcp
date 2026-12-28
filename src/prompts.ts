// MCP Prompt Handlers for NinjaOne MCP Server
// Exposes pre-baked prompt templates via ListPrompts and GetPrompt handlers

import { Server } from "@modelcontextprotocol/server";

/**
 * The UTC calendar date `days` days ago, as YYYY-MM-DD. Prompts that need a
 * date window get it from the server clock instead of asking the model to
 * work out today's date.
 */
function isoDateDaysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function registerPromptHandlers(server: Server): void {
  server.setRequestHandler('prompts/list', async () => ({
    prompts: [
      {
        name: 'device-health-summary',
        description: 'Summarize device health across one or all organizations',
        arguments: [
          {
            name: 'org_name',
            description: 'Filter to a specific organization (optional — checks all orgs if omitted)',
            required: false,
          },
        ],
      },
      {
        name: 'patch-gaps',
        description: 'Find devices with critical/important OS or software patches missing or failing',
        arguments: [
          {
            name: 'org_name',
            description: 'Filter to a specific organization (optional)',
            required: false,
          },
        ],
      },
      {
        name: 'offline-devices',
        description: "Identify devices that haven't checked in recently",
        arguments: [
          {
            name: 'org_name',
            description: 'Filter to a specific organization (optional)',
            required: false,
          },
        ],
      },
    ],
  }));

  server.setRequestHandler('prompts/get', async (request) => {
    const { name, arguments: args } = request.params;

    switch (name) {
      case 'device-health-summary':
        return {
          description: 'Device health summary across organizations',
          messages: [
            {
              role: 'user' as const,
              content: {
                type: 'text' as const,
                text: [
                  `Summarize device health${args?.org_name ? ` for ${args.org_name}` : ' across all organizations'} in NinjaOne.`,
                  '',
                  'Use the available NinjaOne tools to:',
                  '1. Navigate to the organizations domain to identify the target org(s),',
                  '2. Navigate to the devices domain and retrieve devices for those org(s),',
                  '3. Categorize devices by health status (healthy, warning, critical, unknown),',
                  '4. Identify devices with active alerts,',
                  '5. Highlight devices that have open critical or high severity conditions,',
                  '6. Provide a count of devices by OS type and version where available.',
                  '',
                  'Present as a health dashboard: overall summary counts, then a breakdown',
                  'of devices requiring attention ordered by severity.',
                ].join('\n'),
              },
            },
          ],
        };

      case 'patch-gaps':
        return {
          description: 'Find devices with critical/important OS or software patches missing or failing',
          messages: [
            {
              role: 'user' as const,
              content: {
                type: 'text' as const,
                text: [
                  `Find devices with critical or important patches missing${args?.org_name ? ` in ${args.org_name}` : ' across all organizations'}. Use only these read-only NinjaOne tools:`,
                  '',
                  'Paging applies to every step: for each ninjaone_patches_* call without device_id, and for',
                  'ninjaone_organizations_devices, keep calling with the returned cursor while hasMore is true.',
                  'Do not count missing patches (step 2) or failures (steps 3 and 4), or conclude a device has',
                  'no row (step 6), until hasMore is false.',
                  '',
                  '1. Scope: decide the scope before reading any report, and use the same scope for the patch',
                  '   reports and the device inventory.',
                  '   - Named organization: ninjaone_organizations_list returns only { organizations } for the',
                  '     requested page (limit defaults to 50) and no cursor or completion flag. Call it with no',
                  '     arguments. Find the named organization by exact name. Use its id only if exactly one',
                  '     organization matches and the page holds fewer than 50 organizations, so the list is',
                  '     complete. If there is no match, more than one match, or the page is full, do not',
                  '     guess and do not widen to all organizations: stop and ask the user for the verified',
                  '     organization id. Pass that organization_id to every patch report below, and take the',
                  '     device inventory from ninjaone_organizations_devices with the same organization_id.',
                  '   - All organizations: leave organization_id off every patch report, so each report is',
                  '     fleet-wide. Do not use ninjaone_devices_list for the inventory: with no organization_id',
                  '     it can ask the user to pick one organization, and the inventory would then cover only',
                  '     that organization while the reports cover the fleet. Instead call',
                  '     ninjaone_organizations_list with no arguments. If it returns 50 or more organizations, the',
                  '     list may be incomplete; say the fleet scope could not be established and do not present',
                  '     fleet-wide totals. Otherwise, for each organization id call ninjaone_organizations_devices',
                  '     until hasMore is false, and combine those devices as the fleet inventory. If any',
                  '     organization cannot be read, say so and mark the fleet totals incomplete.',
                  '2. Missing OS patches: call ninjaone_patches_os_list with no severity filter, and classify',
                  '   each row by its own severity field. Do not rely on a severity-filtered call: a filter value',
                  '   NinjaOne does not recognise can come back empty, and the tools cannot tell that apart from',
                  '   a real empty result. Count CRITICAL and IMPORTANT rows. Treat REJECTED rows as deliberately',
                  '   declined by policy and list them separately. If a row has no severity, mark that device',
                  '   unknown for missing OS patches instead of compliant.',
                  '3. Failed OS installs: ninjaone_patches_os_installs_list with status FAILED, and again with',
                  '   status INSTALLED and no date bound. The install history keeps each failed attempt, and a',
                  '   later successful retry adds a new record. Drop a FAILED record when a later INSTALLED record',
                  '   exists for the same deviceId and the same patch (match kbNumber, or name when kbNumber is',
                  '   missing). Count only failures that have no later INSTALLED record for that patch. If the',
                  '   timestamps needed to tell which record is later are missing, mark that device unknown for',
                  '   failed OS installs instead of counting the failure.',
                  '4. Third-party software: call ninjaone_patches_software_list with no impact filter. Check each',
                  '   row status before its impact. Exclude rows whose status is REJECTED from the missing or',
                  '   actionable count, and list rejected software patches separately, as step 2 does for OS',
                  '   patches. Of the remaining rows, count those whose own impact field is CRITICAL. Do not rely',
                  '   on an impact-filtered call, for the same reason as step 2. If a row has no impact, mark that',
                  '   device unknown for software patches instead of compliant.',
                  '   Failed software installs: ninjaone_patches_software_installs_list with status FAILED, and',
                  '   again with status INSTALLED and no date bound. The software install history keeps each',
                  '   failed attempt, and a later successful retry adds a new record. Drop a FAILED software',
                  '   record when a later INSTALLED record exists for the same deviceId and the same patch',
                  '   (match title together with productIdentifier, or title alone when productIdentifier is',
                  '   missing). Count only',
                  '   software failures that have no later INSTALLED record for that patch. If the installedAt',
                  '   timestamps needed to tell which record is later are missing, mark that device unknown for',
                  '   failed software installs instead of counting the failure.',
                  '5. Device names and OS: patch rows carry only deviceId. The inventory read in step 1 is the',
                  '   snapshot, and it is the compliance denominator. Join patch rows against that snapshot',
                  '   (ninjaone_organizations_devices for the scoped organization or for each organization).',
                  '   Use ninjaone_devices_get for individual devices only. If a patch row names a deviceId that',
                  '   is not in the snapshot, report it as unmatched and do not drop it silently, and do not add',
                  '   it to the denominator. Before any absence-based conclusion (compliant, or no row in step 6),',
                  '   read the same inventory again. If a snapshot device is missing from that later read, or the',
                  '   later read has a device that was not in the snapshot, note the difference and mark the',
                  '   affected device unknown rather than compliant. Do not change the denominator to the later',
                  '   inventory.',
                  '6. Stale patching: ninjaone_patches_os_installs_list with status INSTALLED and installed_after',
                  `   ${isoDateDaysAgo(30)} (30 days ago). Report devices with no row as 'no successful OS patch`,
                  "   install in 30 days', and note this can also mean nothing was pending.",
                  '',
                  'Report only what the tools returned. If a tool errors or is unavailable, say so and do not',
                  'estimate counts. Count a device as compliant only when every category above was read in full',
                  'for the same scope and none of them is unknown for that device. Otherwise list the device,',
                  'or the whole report, as unknown rather than compliant.',
                  '',
                  'Present as a patch compliance report:',
                  '- Summary: total devices checked, compliant count, non-compliant count',
                  '- Table of non-compliant devices (device name, organization, OS, missing patch count, most',
                  '  severe patches), sorted by severity, then missing patch count; group by organization for',
                  '  multi-org views',
                  '- Recommendations for any devices that need immediate attention.',
                ].join('\n'),
              },
            },
          ],
        };

      case 'offline-devices':
        return {
          description: "Identify devices that haven't checked in recently",
          messages: [
            {
              role: 'user' as const,
              content: {
                type: 'text' as const,
                text: [
                  `Identify devices that haven't checked in recently${args?.org_name ? ` in ${args.org_name}` : ' across all organizations'}.`,
                  '',
                  'Use the available NinjaOne tools to:',
                  '1. Navigate to the devices domain and retrieve all devices with their last-seen timestamps,',
                  '2. Flag devices offline for: 24+ hours (warn), 3+ days (concern), 7+ days (critical),',
                  '3. For each offline device, note: device name, org, device type, last seen timestamp,',
                  '4. Separate expected offline devices (servers vs workstations) if device type is available,',
                  '5. Check if offline devices have any associated open alerts.',
                  '',
                  'Present as an offline device report:',
                  '- Summary counts by offline duration bucket',
                  '- Critical (7+ days) list first, then concern (3-7 days), then warnings (1-3 days)',
                  '- Recommend which devices to investigate first and suggested investigation steps.',
                ].join('\n'),
              },
            },
          ],
        };

      default:
        throw new Error(`Unknown prompt: ${name}`);
    }
  });
}
