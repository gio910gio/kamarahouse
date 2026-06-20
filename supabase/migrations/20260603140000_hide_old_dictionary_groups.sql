-- Hide legacy code-directory entries that are not part of the Excel-backed groups.
update public.dictionary_items
set is_active = false,
    updated_at = now()
where group_key in ('quality', 'country')
   or (group_key = 'unit' and code in ('sqm', 'cbm', 'piece', 'linear_m', 'ton'));
