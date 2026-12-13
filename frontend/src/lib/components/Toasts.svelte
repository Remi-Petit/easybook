<script lang="ts">
	import { t } from '$lib/i18n/state.svelte';
	import { sync } from '$lib/offline/sync.svelte';
	import { dismissToast, toasts } from '$lib/toasts.svelte';

	let host = $state<HTMLDivElement>();

	// Couche supérieure : sans elle, un `<dialog>` modal ouvert masque les messages.
	$effect(() => {
		if (!host) return;
		const open = host.matches(':popover-open');
		if (toasts.items.length > 0 && !open) host.showPopover();
		else if (toasts.items.length === 0 && open) host.hidePopover();
	});
</script>

<!-- `aria-live` : un lecteur d'écran annonce le message sans voler le focus. -->
<div bind:this={host} class="toasts" popover="manual" role="status" aria-live="polite">
	{#each toasts.items as toast (toast.id)}
		<div class="toast" data-tone={toast.tone}>
			<div class="toast-head">
				{#if toast.href}
					<!-- Le message mène à la page qu'il annonce (épingles, hors ligne). -->
					<a
						class="toast-text toast-link"
						href={toast.href}
						data-sveltekit-reload={sync.online ? undefined : ''}
						onclick={() => dismissToast(toast.id)}
					>
						{toast.title}
					</a>
				{:else}
					<span class="toast-text">{toast.title}</span>
				{/if}
				<button
					class="toast-close"
					type="button"
					aria-label={t('common.dismiss')}
					onclick={() => dismissToast(toast.id)}
				>
					×
				</button>
			</div>
			{#if toast.detail}
				<span class="toast-detail">{toast.detail}</span>
			{/if}
			<!-- La barre *est* la minuterie : elle se vide en `life`, et sa fin
			     retire le message. -->
			<div class="toast-bar">
				<span
					style:animation-duration="{toast.life}ms"
					onanimationend={() => dismissToast(toast.id)}
				></span>
			</div>
		</div>
	{/each}
</div>
