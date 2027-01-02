<script lang="ts">
  import { errorMessage, getMementoFlags, updateMementoFlags, type MementoFlags } from '#lib/ai-edit/ai-edit-api.ts';
  import { mementoFlags } from '#lib/ai-edit/flags.svelte.ts';
  import SettingAccordion from '#lib/components/shared-components/settings/SettingAccordion.svelte';
  import SettingInputField from '#lib/components/shared-components/settings/SettingInputField.svelte';
  import SettingSwitch from '#lib/components/shared-components/settings/SettingSwitch.svelte';
  import { SettingInputFieldType } from '#lib/constants.ts';
  import { Button, LoadingSpinner, toastManager } from '@immich/ui';
  import { cloneDeep, isEqual } from 'lodash-es';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { fade } from 'svelte/transition';

  let saved = $state<MementoFlags | null>(null);
  let defaults = $state<MementoFlags | null>(null);
  let edit = $state<MementoFlags | null>(null);
  let loadError = $state('');
  let saving = $state(false);

  const apply = (response: { flags: MementoFlags; defaults: MementoFlags }) => {
    saved = response.flags;
    defaults = response.defaults;
    edit = cloneDeep(response.flags);
    mementoFlags.value = response.flags;
  };

  onMount(async () => {
    try {
      apply(await getMementoFlags());
    } catch (error) {
      loadError = errorMessage(error);
    }
  });

  const showResetToDefault = $derived(!!saved && !!defaults && !isEqual(saved, defaults));

  const handleReset = () => {
    edit = cloneDeep(saved);
    toastManager.info($t('admin.reset_settings_to_recent_saved'));
  };

  const handleResetToDefault = () => {
    edit = cloneDeep(defaults);
    toastManager.info($t('admin.reset_settings_to_default'));
  };

  const handleSave = async () => {
    if (!edit) {
      return;
    }
    saving = true;
    try {
      apply(await updateMementoFlags(edit));
      toastManager.primary($t('settings_saved'));
    } catch (error) {
      toastManager.danger(errorMessage(error));
    } finally {
      saving = false;
    }
  };
</script>

<div class="mt-2">
  <div in:fade={{ duration: 500 }}>
    {#if loadError}
      <p class="text-sm text-red-600 dark:text-red-400">Couldn't load Memento's features: {loadError}</p>
    {:else if !edit || !saved}
      <LoadingSpinner />
    {:else}
      <form autocomplete="off" onsubmit={(event) => event.preventDefault()}>
        <div class="flex flex-col gap-4">
          <SettingAccordion
            key="memento-gemini"
            title="Gemini AI Edits"
            subtitle="Edits made by Google's Gemini. Off: nothing is sent to Google."
          >
            <div class="ms-4 mt-4 flex flex-col gap-4">
              <SettingSwitch
                title="Enable Gemini AI edits"
                subtitle="AI Edit on the web and in the app. Off hides it; saved edits stay."
                bind:checked={edit.gemini.enabled}
                isEdited={edit.gemini.enabled !== saved.gemini.enabled}
              />

              <SettingSwitch
                title="Enable AI tools: presets and highlighting"
                subtitle="Preset edits (Unblur, Enhance, Better sky…) and brushing over an area to edit just that part. Each costs like an AI edit."
                disabled={!edit.gemini.enabled}
                bind:checked={edit.gemini.tools}
                isEdited={edit.gemini.tools !== saved.gemini.tools}
              />

              <hr />

              <SettingSwitch
                title="Allow full quality (4K)"
                subtitle="Edits phone photos at 4K (about ₹12 each). Off: 2K (about ₹5)."
                disabled={!edit.gemini.enabled}
                bind:checked={edit.gemini.allow4k}
                isEdited={edit.gemini.allow4k !== saved.gemini.allow4k}
              />
              <SettingInputField
                inputType={SettingInputFieldType.NUMBER}
                label="AI edits per person per day"
                description="Resets at midnight. Memento admin can set a different limit for one person."
                min={0}
                max={1000}
                bind:value={edit.gemini.dailyLimitPerUser}
                disabled={!edit.gemini.enabled}
                isEdited={edit.gemini.dailyLimitPerUser !== saved.gemini.dailyLimitPerUser}
              />
              <SettingInputField
                inputType={SettingInputFieldType.NUMBER}
                label="AI edits per month, everyone together"
                description="Caps the monthly Gemini bill."
                min={0}
                max={10_000}
                bind:value={edit.gemini.monthlyLimitTotal}
                disabled={!edit.gemini.enabled}
                isEdited={edit.gemini.monthlyLimitTotal !== saved.gemini.monthlyLimitTotal}
              />
            </div>
          </SettingAccordion>

          <SettingAccordion
            key="memento-live-albums"
            title="Live Albums"
            subtitle="Albums of chosen people, kept up to date."
          >
            <div class="ms-4 mt-4 flex flex-col gap-4">
              <SettingSwitch
                title="Enable live albums"
                subtitle="Albums that fill themselves with photos of chosen people. Off: they stay as normal albums."
                bind:checked={edit.liveAlbums.enabled}
                isEdited={edit.liveAlbums.enabled !== saved.liveAlbums.enabled}
              />
            </div>
          </SettingAccordion>

          <SettingAccordion
            key="memento-ask-photos"
            title="Ask Photos"
            subtitle="Type a question like “Mom and me at the beach last December”."
          >
            <div class="ms-4 mt-4 flex flex-col gap-4">
              <SettingSwitch
                title="Enable Ask Photos"
                subtitle="Search by asking a question. Nothing leaves our servers."
                bind:checked={edit.askPhotos.enabled}
                isEdited={edit.askPhotos.enabled !== saved.askPhotos.enabled}
              />
            </div>
          </SettingAccordion>

          <SettingAccordion
            key="memento-captions"
            title="Captions for new photos"
            subtitle="A one-sentence description of each photo, for Ask and memories."
          >
            <div class="ms-4 mt-4 flex flex-col gap-4">
              <SettingSwitch
                title="Caption new photos"
                subtitle="At night, and by day when the server is quiet, so Ask can find them. Captions stay when off."
                bind:checked={edit.captions.enabled}
                isEdited={edit.captions.enabled !== saved.captions.enabled}
              />
            </div>
          </SettingAccordion>

          <SettingAccordion
            key="memento-memories"
            title="Memories"
            subtitle="Themed memories and weekly creations, for people who turn them on."
          >
            <div class="ms-4 mt-4 flex flex-col gap-4">
              <SettingSwitch
                title="Make themed memories"
                subtitle="Spotlights, Best of last month, trips and big days, each morning, for people who turn them on."
                bind:checked={edit.themedMemories.enabled}
                isEdited={edit.themedMemories.enabled !== saved.themedMemories.enabled}
              />

              <SettingSwitch
                title="More memory themes"
                subtitle="Memories from what's in the photos (food, pets, scenery and more), at least every 2 days."
                disabled={!edit.themedMemories.enabled}
                bind:checked={edit.themedMemories.topics}
                isEdited={edit.themedMemories.topics !== saved.themedMemories.topics}
              />

              <SettingSwitch
                title="People and calendar memories"
                subtitle="People over the years and together, best moments, seasons, the year, Diwali and Holi."
                disabled={!edit.themedMemories.enabled}
                bind:checked={edit.themedMemories.peopleAndCalendar}
                isEdited={edit.themedMemories.peopleAndCalendar !== saved.themedMemories.peopleAndCalendar}
              />

              <hr />

              <SettingSwitch
                title="Make collages, recap videos, animations and cinematic photos"
                subtitle="Once a week, from the week's best memory, saved to the person's library."
                bind:checked={edit.creations.enabled}
                isEdited={edit.creations.enabled !== saved.creations.enabled}
              />

              <hr />

              <SettingSwitch
                title="Keep nudity out of memories"
                subtitle="New memories, Memento's and Immich's, leave out photos and videos with nudity, for everyone. A photo stays out until it's checked."
                bind:checked={edit.nudityFilter.enabled}
                isEdited={edit.nudityFilter.enabled !== saved.nudityFilter.enabled}
              />
            </div>
          </SettingAccordion>

          <SettingAccordion key="memento-editing" title="Editing" subtitle="Adjust in the photo editor.">
            <div class="ms-4 mt-4 flex flex-col gap-4">
              <SettingSwitch
                title="Enable Adjust: sliders, filters and straighten"
                subtitle="Edits on your own device, saved as a copy next to the original."
                bind:checked={edit.adjust.enabled}
                isEdited={edit.adjust.enabled !== saved.adjust.enabled}
              />
            </div>
          </SettingAccordion>

          <SettingAccordion key="memento-videos" title="Videos" subtitle="Cleaner sound for your videos.">
            <div class="ms-4 mt-4 flex flex-col gap-4">
              <SettingSwitch
                title="Reduce noise for videos"
                subtitle="Cleans up wind, traffic and hum in your videos' sound, saved as a copy."
                bind:checked={edit.reduceNoise.enabled}
                isEdited={edit.reduceNoise.enabled !== saved.reduceNoise.enabled}
              />
            </div>
          </SettingAccordion>

          <SettingAccordion key="memento-backup" title="Backup" subtitle="Smaller backups from the phone app.">
            <div class="ms-4 mt-4 flex flex-col gap-4">
              <SettingSwitch
                title="Enable Storage saver"
                subtitle="Lets each person back up smaller copies from the phone app: 1080p, or 2K with Storage saver, high."
                bind:checked={edit.storageSaver.enabled}
                isEdited={edit.storageSaver.enabled !== saved.storageSaver.enabled}
              />
            </div>
          </SettingAccordion>

          <div class="mt-8 flex justify-between gap-2">
            <div class="left">
              {#if showResetToDefault}
                <Button variant="ghost" shape="round" size="small" onclick={handleResetToDefault}>
                  {$t('reset_to_default')}
                </Button>
              {/if}
            </div>

            <div class="flex gap-1">
              <Button shape="round" size="small" color="secondary" onclick={handleReset}>{$t('reset')}</Button>
              <Button shape="round" type="submit" disabled={saving} size="small" onclick={handleSave}>
                {$t('save')}
              </Button>
            </div>
          </div>
        </div>
      </form>
    {/if}
  </div>
</div>
