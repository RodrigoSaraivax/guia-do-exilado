-- Headless PoB2 trade upgrade bridge, ported from PoB2's TradeQuery files; never changes the build.

local dkjson = require("dkjson")
local tradeHelpers = LoadModule("Classes/TradeHelpers")

local m_max = math.max
local m_min = math.min
local m_ceil = math.ceil
local m_floor = math.floor
local m_abs = math.abs
local s_format = string.format
local t_insert = table.insert
local t_sort = table.sort

local M = {}

local BASE_SLOTS = {
	"Weapon 1", "Weapon 2", "Weapon 1 Swap", "Weapon 2 Swap",
	"Helmet", "Body Armour", "Gloves", "Boots",
	"Amulet", "Ring 1", "Ring 2", "Ring 3", "Belt",
	"Charm 1", "Charm 2", "Charm 3", "Flask 1", "Flask 2",
}

local AUGMENTABLE_SLOTS = {
	["Weapon 1"] = true,
	["Weapon 2"] = true,
	["Weapon 1 Swap"] = true,
	["Weapon 2 Swap"] = true,
	["Helmet"] = true,
	["Body Armour"] = true,
	["Gloves"] = true,
	["Boots"] = true,
}

local IGNORED_PSEUDO = {
	"^pseudo.lake",
	"^pseudo.pseudo_lake",
	"^pseudo.pseudo_logbook",
	"^pseudo.pseudo_temple",
	"^pseudo.pseudo_map",
	"^pseudo.pseudo_ritual",
}

local _queryModsCache = nil

local function get_query_mods()
	if _queryModsCache then
		return _queryModsCache
	end
	local ok, mod_data = pcall(LoadModule, "Data/QueryMods.lua")
	if not ok or type(mod_data) ~= "table" then
		error({
			code = "QUERY_MODS_MISSING",
			message = "Data/QueryMods.lua could not be loaded from PoB2 installation: " .. tostring(mod_data),
		})
	end
	_queryModsCache = mod_data
	return _queryModsCache
end

local function num(v, fallback)
	if type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge then
		return v
	end
	return fallback or 0
end

local function sanitize_number(v)
	if type(v) ~= "number" or v ~= v or v == math.huge or v == -math.huge then
		return 0
	end
	return v
end

local function swap_inverse(mod_line)
	if mod_line:match("increased") then
		mod_line = mod_line:gsub("([^ ]+) increased", "%1 reduced")
	elseif mod_line:match("reduced") then
		mod_line = mod_line:gsub("([^ ]+) reduced", "%1 increased")
	elseif mod_line:match("more") then
		mod_line = mod_line:gsub("([^ ]+) more", "%1 less")
	elseif mod_line:match("less") then
		mod_line = mod_line:gsub("([^ ]+) less", "%1 more")
	elseif mod_line:match("expires ([^ ]+) slower") then
		mod_line = mod_line:gsub("([^ ]+) slower", "%1 faster")
	elseif mod_line:match("expires ([^ ]+) faster") then
		mod_line = mod_line:gsub("([^ ]+) faster", "%1 slower")
	end
	return mod_line
end

local function find_power_stat(stat_name)
	for _, s in ipairs(data.powerStatList or {}) do
		if s.stat == stat_name then
			return s
		end
	end
	return nil
end

local function resolve_stat_weights(raw_weights)
	local resolved = {}
	if type(raw_weights) == "table" and #raw_weights > 0 then
		for _, entry in ipairs(raw_weights) do
			local stat_key = tostring(entry.stat or "")
			local weight_mult = num(entry.weightMult or entry.weight_mult, 0)
			if stat_key ~= "" and weight_mult > 0 then
				local def = find_power_stat(stat_key)
				t_insert(resolved, {
					stat = stat_key,
					label = tostring(entry.label or (def and def.label) or stat_key),
					weightMult = weight_mult,
					transform = def and def.transform or nil,
				})
			end
		end
	end
	if #resolved == 0 then
		t_insert(resolved, { stat = "FullDPS", label = "Full DPS", weightMult = 1.0 })
		t_insert(resolved, { stat = "TotalEHP", label = "Effective Hit Pool", weightMult = 0.5 })
	end
	return resolved
end

local function weighted_ratio_outputs(base_output, new_output, stat_weights)
	local mean_stat_diff = 0
	local max_inc = (data.misc and data.misc.maxStatIncrease) or 2

	local function ratio_mod_sums(...)
		local base_mod_sum = 0
		local new_mod_sum = 0
		for _, mod in ipairs({ ... }) do
			base_mod_sum = base_mod_sum + data.powerStatList.GetFromOutput(base_output, mod, true)
			new_mod_sum = new_mod_sum + data.powerStatList.GetFromOutput(new_output, mod, true)
		end
		if base_mod_sum == math.huge then
			return 0
		elseif new_mod_sum == math.huge then
			return max_inc
		else
			return m_min(new_mod_sum / ((base_mod_sum ~= 0) and base_mod_sum or 1), max_inc)
		end
	end

	for _, stat_table in ipairs(stat_weights) do
		local mod_sum_ratio
		if stat_table.stat == "FullDPS" and not (base_output["FullDPS"] and new_output["FullDPS"]) then
			mod_sum_ratio = ratio_mod_sums({ stat = "TotalDPS" }, { stat = "TotalDotDPS" }, { stat = "CombinedDPS" })
		else
			mod_sum_ratio = ratio_mod_sums(stat_table)
		end
		if stat_table.transform then
			mod_sum_ratio = stat_table.transform(mod_sum_ratio)
		end
		mean_stat_diff = mean_stat_diff + mod_sum_ratio * stat_table.weightMult
	end
	return sanitize_number(mean_stat_diff)
end

local function get_trade_stat_value(output, stat_table, use_full_dps_fallback)
	if use_full_dps_fallback then
		return data.powerStatList.GetFromOutput(output, { stat = "TotalDPS" }, true)
			+ data.powerStatList.GetFromOutput(output, { stat = "TotalDotDPS" }, true)
			+ data.powerStatList.GetFromOutput(output, { stat = "CombinedDPS" }, true)
	end
	return data.powerStatList.GetFromOutput(output, stat_table, true)
end

local function get_trade_stat_ratio(base_output, new_output, stat_table)
	local max_inc = (data.misc and data.misc.maxStatIncrease) or 2
	local use_fallback = stat_table.stat == "FullDPS" and not (base_output.FullDPS and new_output.FullDPS)
	local base_stat = get_trade_stat_value(base_output, stat_table, use_fallback)
	local new_stat = get_trade_stat_value(new_output, stat_table, use_fallback)
	if base_stat == math.huge then
		return new_stat == math.huge and 1 or 0
	elseif new_stat == math.huge then
		return max_inc
	elseif base_stat == 0 then
		if new_stat == 0 then
			return 1
		end
		return new_stat > 0 and max_inc or 0
	end
	return m_min(new_stat / ((base_stat ~= 0) and base_stat or 1), max_inc)
end

local function compute_stat_details(base_output, new_output, stat_weights)
	local details = {}
	for _, stat_table in ipairs(stat_weights) do
		local stat_ratio = get_trade_stat_ratio(base_output, new_output, stat_table)
		local percent_change = (stat_ratio - 1) * 100
		if stat_table.transform then
			percent_change = (stat_table.transform(stat_ratio) - stat_table.transform(1)) * 100
		end
		t_insert(details, {
			label = stat_table.label,
			stat = stat_table.stat,
			percent_change = sanitize_number(percent_change),
			weight_mult = num(stat_table.weightMult, 0),
		})
	end
	return details
end

local function get_result_score_percent(details)
	if not details or #details == 0 then
		return 0
	end
	local total_weight = 0
	local score_percent = 0
	for _, detail in ipairs(details) do
		local wm = num(detail.weight_mult, 0)
		total_weight = total_weight + wm
		score_percent = score_percent + num(detail.percent_change, 0) * wm
	end
	return total_weight > 0 and sanitize_number(score_percent / total_weight) or 0
end

local function normalize_category_for_query_mods(item_category, mod_table)
	if item_category == "weapon.flail" then
		return "Flail"
	end
	if item_category == "Life Flask" then
		return "LifeFlask"
	end
	if item_category == "Mana Flask" then
		return "ManaFlask"
	end
	return item_category
end

local function resolve_slot_and_item(slot_name, node_id)
	local it = build.itemsTab
	if it.UpdateSockets then
		pcall(function() it:UpdateSockets() end)
	end
	if node_id then
		local nid = tonumber(node_id)
		local sock = nid and it.sockets and it.sockets[nid]
		if not sock then
			error({ code = "SLOT_INVALID", message = "Unknown jewel socket: " .. tostring(node_id) })
		end
		local existing = sock.selItemId and it.items[sock.selItemId] or nil
		return sock, "Jewel " .. tostring(nid), existing, nid
	end
	local name = tostring(slot_name or "Weapon 1")
	local slot = it.slots[name]
	if not slot then
		error({ code = "SLOT_INVALID", message = "Unknown slot: " .. name })
	end
	local existing = slot.selItemId and it.items[slot.selItemId] or nil
	return slot, name, existing, nil
end

local function resolve_category(slot_name, existing_item, jewel_type)
	local q_str, cat = tradeHelpers.getTradeCategory(slot_name, existing_item)
	if not cat then
		return nil, nil
	end
	if cat == "Jewel" then
		cat = tostring(jewel_type or "Base") .. "Jewel"
	elseif cat == "weapon.flail" then
		cat = "Flail"
	elseif cat == "Life Flask" then
		cat = "LifeFlask"
	elseif cat == "Mana Flask" then
		cat = "ManaFlask"
	end
	return q_str, cat
end

local function is_weapon_category(q_str)
	return type(q_str) == "string" and q_str:sub(1, 7) == "weapon."
end

local function parse_item_raw(raw)
	local item = new("Item")
	if type(item.Item) == "function" then
		return item:Item(raw)
	end
	item:ParseRaw(sanitiseText and sanitiseText(raw) or raw)
	return item
end

local function url_encode_str(str)
	return tostring(str or ""):gsub("([^%w%-%.%_%~])", function(c)
		return s_format("%%%02X", string.byte(c))
	end)
end

local function url_decode_str(str)
	return tostring(str or ""):gsub("+", " "):gsub("%%(%x%x)", function(h)
		return string.char(tonumber(h, 16))
	end)
end

local function encode_trade_url(league, query_table)
	local encoded_league = tostring(league or "Standard"):gsub("[^%w%-%.%_%~]", function(c)
		return s_format("%%%02X", string.byte(c))
	end):gsub(" ", "+")
	local json_str = dkjson.encode(query_table)
	if tradeHelpers and type(tradeHelpers.B64GzipEncode) == "function" then
		local encoded_q = tradeHelpers.B64GzipEncode(json_str)
		if encoded_q then
			return "https://pathofexile2.com/trade/search/poe2/" .. encoded_league .. "/" .. encoded_q
		end
	end
	return "https://pathofexile2.com/trade/search/poe2/" .. encoded_league .. "?q=" .. url_encode_str(json_str)
end

local function parse_trade_color_tone(line)
	if line:find("%^x33FF77") then
		return "positive"
	elseif line:find("%^xDD0022") then
		return "negative"
	end
	return "neutral"
end

local function strip_pob_colors(line)
	return tostring(line or ""):gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")
end

local function build_item_summary(item)
	if not item then
		return nil
	end
	return {
		name = item.title or item.name or "",
		title = item.name or "",
		base_name = item.baseName or "",
		rarity = item.rarity or "NORMAL",
		type = item.type or (item.base and item.base.type) or "",
		raw = item.raw or "",
	}
end

-- unique search: begin
-- Only when the slot's own item is a unique: a rare in the slot has no copy to look for.
local function unique_search_target(only_unique, item)
	if only_unique ~= true or not item or item.rarity ~= "UNIQUE" then
		return nil
	end
	if type(item.title) ~= "string" or item.title == "" then
		return nil
	end
	return { name = item.title, type = item.baseName }
end

local function search_rarity(target)
	return target and "unique" or "nonunique"
end

local function apply_unique_target(query, target)
	if not target or type(query) ~= "table" then
		return
	end
	query.name = target.name
	if type(target.type) == "string" and target.type ~= "" then
		query.type = target.type
	end
end
-- unique search: end

local function normalize_ws(s)
	return tostring(s or ""):gsub("%s+", " "):gsub("^ ", ""):gsub(" $", ""):lower()
end

local function item_signature(item)
	if not item then
		return ""
	end
	local parts = {
		normalize_ws(item.rarity),
		normalize_ws(item.title),
		normalize_ws(item.baseName),
		tostring(item.quality or 0),
	}
	for _, list_name in ipairs({ "enchantModLines", "runeModLines", "implicitModLines", "explicitModLines" }) do
		for _, ml in ipairs(item[list_name] or {}) do
			if ml and ml.line and ml.line ~= "" then
				t_insert(parts, list_name .. ":" .. normalize_ws(strip_pob_colors(ml.line)))
			end
		end
	end
	return table.concat(parts, "\n")
end

local function recalc_build_output()
	for _ = 1, 4 do
		local level = build.characterLevel
		build.buildFlag = true
		if type(runCallback) == "function" then
			runCallback("OnFrame")
		elseif build.BuildOutput then
			build:BuildOutput()
		end
		if build.characterLevel == level and not build.buildFlag then
			return
		end
	end
end

local function with_temporary_baseline(slot, phys_slot, existing_item, baseline_raw, recalc, fn)
	local raw_str = type(baseline_raw) == "string" and baseline_raw or ""
	if raw_str:gsub("%s+", "") == "" then
		return fn(existing_item)
	end

	local it = build.itemsTab
	local ok_parse, tmp_item = pcall(parse_item_raw, raw_str)
	if not ok_parse or not tmp_item or not tmp_item.base or not it:IsItemValidForSlot(tmp_item, phys_slot) then
		error({
			code = "BASELINE_INVALID",
			message = "Copied item is not valid for slot: " .. tostring(phys_slot),
		})
	end

	if existing_item and item_signature(existing_item) == item_signature(tmp_item) then
		return fn(existing_item)
	end

	local prev_id = slot.selItemId or 0
	it:AddItem(tmp_item, true)
	local added_id = tmp_item.id

	local function cleanup()
		pcall(function()
			slot:SetSelItemId(prev_id)
			it.items[added_id] = nil
			for idx = #it.itemOrderList, 1, -1 do
				if it.itemOrderList[idx] == added_id then
					table.remove(it.itemOrderList, idx)
					break
				end
			end
			it:PopulateSlots()
			if recalc then
				recalc_build_output()
			else
				build.buildFlag = true
			end
		end)
	end

	local ok, res = xpcall(function()
		slot:SetSelItemId(added_id)
		it:PopulateSlots()
		if recalc then
			recalc_build_output()
		end
		return fn(tmp_item)
	end, function(err)
		return err
	end)

	cleanup()
	if not ok then
		error(res)
	end
	return res
end

local function extract_raw_header(raw)
	local item_class = ""
	local lines = {}
	for line in (tostring(raw or "") .. "\n"):gmatch("([^\r\n]*)\r?\n") do
		local trimmed = line:gsub("^%s+", ""):gsub("%s+$", "")
		if trimmed ~= "" then
			local cls = trimmed:match("^Item Class:%s*(.+)$")
			if cls then
				item_class = cls
			elseif not trimmed:match("^Rarity:") and not trimmed:match("^%-+$") then
				t_insert(lines, trimmed)
			end
		end
	end
	return item_class, lines[1] or ""
end

local function names_match_for_slot(copied_item, eq_item)
	if not copied_item or not eq_item then
		return false, 0
	end
	local c_title = normalize_ws(copied_item.title)
	local c_base = normalize_ws(copied_item.baseName)
	local e_title = normalize_ws(eq_item.title)
	local e_base = normalize_ws(eq_item.baseName)
	if c_title ~= "" and e_title ~= "" and c_title == e_title and c_base == e_base then
		return true, 3
	end
	if c_title ~= "" and e_title ~= "" and c_title == e_title then
		return true, 2
	end
	if c_base ~= "" and e_base ~= "" and c_base == e_base then
		return true, 1
	end
	return false, 0
end

function M.detect_slot_for_item(params)
	local raw_str = tostring(params.item_raw or "")
	local raw_class, raw_name = extract_raw_header(raw_str)
	if raw_str:gsub("%s+", "") == "" then
		return {
			matched = false,
			reason = "empty",
			item_class = raw_class,
			item_name = raw_name,
		}
	end

	local ok_parse, item = pcall(parse_item_raw, raw_str)
	if not ok_parse or not item or not item.base then
		return {
			matched = false,
			reason = "not_equippable",
			item_class = raw_class,
			item_name = raw_name,
		}
	end

	local it = build.itemsTab
	if it.UpdateSockets then
		pcall(function() it:UpdateSockets() end)
	end

	local jewel_type = "Base"
	if (item.baseName or ""):find("Time%-Lost") or raw_str:find("Radius:") then
		jewel_type = "Radius"
	end

	local candidates = {}
	for _, slot_name in ipairs(BASE_SLOTS) do
		local slot = it.slots[slot_name]
		if slot and slot.shown and slot.shown() then
			local q_str, cat = resolve_category(slot_name, item, jewel_type)
			if cat ~= nil and q_str ~= "flask" and it:IsItemValidForSlot(item, slot_name) then
				local existing = slot.selItemId and it.items[slot.selItemId] or nil
				t_insert(candidates, {
					slot_name = slot_name,
					label = slot.label or slot_name,
					node_id = nil,
					is_swap = slot_name:find(" Swap$") ~= nil,
					existing = existing,
				})
			end
		end
	end

	local active_sockets = {}
	for node_id, sock in pairs(it.sockets or {}) do
		if not sock.inactive then
			t_insert(active_sockets, node_id)
		end
	end
	t_sort(active_sockets)
	for _, node_id in ipairs(active_sockets) do
		local sock = it.sockets[node_id]
		local phys_slot = "Jewel " .. tostring(node_id)
		local q_str, cat = resolve_category(phys_slot, item, jewel_type)
		if cat ~= nil and q_str ~= "flask" and it:IsItemValidForSlot(item, phys_slot) then
			local existing = sock.selItemId and it.items[sock.selItemId] or nil
			t_insert(candidates, {
				slot_name = phys_slot,
				label = sock.label or ("Socket #" .. tostring(node_id)),
				node_id = node_id,
				is_swap = false,
				existing = existing,
			})
		end
	end

	if #candidates == 0 then
		return {
			matched = false,
			reason = "not_equippable",
			item_class = raw_class,
			item_name = (item.title and item.title ~= "" and item.title) or item.baseName or raw_name,
			item = build_item_summary(item),
		}
	end

	local primary = {}
	for _, c in ipairs(candidates) do
		if not c.is_swap then
			t_insert(primary, c)
		end
	end
	local pool = #primary > 0 and primary or candidates

	local chosen = pool[1]
	if #pool > 1 then
		local best_score = 0
		local best_count = 0
		local best_cand = nil
		for _, c in ipairs(pool) do
			local _, sc = names_match_for_slot(item, c.existing)
			if sc > best_score then
				best_score = sc
				best_count = 1
				best_cand = c
			elseif sc == best_score and sc > 0 then
				best_count = best_count + 1
			end
		end
		if best_score > 0 and best_count == 1 and best_cand then
			chosen = best_cand
		end
	end

	local needs_temp_baseline = true
	if chosen.existing and item_signature(chosen.existing) == item_signature(item) then
		needs_temp_baseline = false
	end

	return {
		matched = true,
		slot_name = chosen.slot_name,
		slot_label = chosen.label,
		node_id = chosen.node_id,
		jewel_type = jewel_type,
		item = build_item_summary(item),
		equipped = build_item_summary(chosen.existing),
		needs_temp_baseline = needs_temp_baseline,
	}
end

function M.get_meta(_params)
	local it = build.itemsTab
	if it.UpdateSockets then
		pcall(function() it:UpdateSockets() end)
	end
	local slots = {}
	local active_jewel_sockets = {
		["Weapon 1"] = {}, ["Weapon 2"] = {}, ["Weapon 1 Swap"] = {}, ["Weapon 2 Swap"] = {},
		["Helmet"] = {}, ["Body Armour"] = {}, ["Gloves"] = {}, ["Boots"] = {},
		["Belt"] = {}, ["Ring 1"] = {}, ["Ring 2"] = {}, ["Ring 3"] = {},
	}
	for index, slot in pairs(it.slots) do
		if index:find("Jewel Socket") and slot.shown and slot.shown() and slot.parentSlot and active_jewel_sockets[slot.parentSlot.slotName] then
			t_insert(active_jewel_sockets[slot.parentSlot.slotName], slot)
		end
	end
	for _, list in pairs(active_jewel_sockets) do
		t_sort(list, function(a, b) return (a.label or "") < (b.label or "") end)
	end

	local function add_slot(slot_obj, display_label, node_id)
		local sname = slot_obj.slotName
		local existing = slot_obj.selItemId and it.items[slot_obj.selItemId] or nil
		local q_str, cat = resolve_category(sname, existing, "Base")
		local supported = cat ~= nil and q_str ~= "flask"
		t_insert(slots, {
			slot_name = sname,
			label = display_label or slot_obj.label or sname,
			node_id = node_id,
			is_jewel = node_id ~= nil or sname:find("Jewel") ~= nil,
			is_weapon = is_weapon_category(q_str),
			is_augmentable = AUGMENTABLE_SLOTS[sname] == true,
			is_amulet = sname == "Amulet",
			category_query = q_str,
			category_label = cat,
			supported = supported,
			equipped = build_item_summary(existing),
		})
	end

	for _, slot_name in ipairs(BASE_SLOTS) do
		local slot = it.slots[slot_name]
		if slot and slot.shown and slot.shown() then
			add_slot(slot, slot_name, nil)
		end
		if active_jewel_sockets[slot_name] then
			for _, js in ipairs(active_jewel_sockets[slot_name]) do
				add_slot(js, js.label, nil)
			end
		end
	end

	local active_sockets = {}
	for node_id, slot in pairs(it.sockets or {}) do
		if not slot.inactive then
			t_insert(active_sockets, node_id)
		end
	end
	t_sort(active_sockets)
	for _, node_id in ipairs(active_sockets) do
		local sock = it.sockets[node_id]
		add_slot(sock, sock.label or ("Socket #" .. tostring(node_id)), node_id)
	end

	local power_stats = {}
	for _, stat in ipairs(data.powerStatList or {}) do
		if not stat.ignoreForItems and stat.stat and stat.label ~= "Name" then
			t_insert(power_stats, {
				stat = stat.stat,
				label = stat.label,
				has_transform = stat.transform ~= nil,
			})
		end
	end

	local main_skill = ""
	if build.skillsTab and build.skillsTab.socketGroupList and build.mainSocketGroup then
		local grp = build.skillsTab.socketGroupList[build.mainSocketGroup]
		if grp then
			main_skill = grp.displayLabel or grp.label or ""
		end
	end
	local out = build.calcsTab and build.calcsTab.mainOutput or {}

	return {
		slots = slots,
		power_stats = power_stats,
		default_weights = {
			{ stat = "FullDPS", label = "Full DPS", weightMult = 1.0 },
			{ stat = "TotalEHP", label = "Effective Hit Pool", weightMult = 0.5 },
		},
		build_meta = {
			name = build.buildName or "",
			class_name = build.spec and build.spec.curClassName or "",
			ascendancy = build.spec and build.spec.curAscendClassName or "",
			level = build.characterLevel or 1,
			main_skill = main_skill,
			str = sanitize_number(out.Str),
			dex = sanitize_number(out.Dex),
			int = sanitize_number(out.Int),
		},
	}
end

function M.list_slot_mods(params)
	local mod_data = get_query_mods()
	local slot, phys_slot, existing = resolve_slot_and_item(params.slot_name, params.node_id)
	return with_temporary_baseline(slot, phys_slot, existing, params.baseline_item_raw, false, function(active_item)
		local _, item_category = resolve_category(phys_slot, active_item, params.jewel_type or "Base")
		if not item_category then
			return { mods = {} }
		end

		local mods = {}
		local included = {}
		for _, mod_type in ipairs({ "Explicit", "Implicit", "Corrupted" }) do
			for _, entry in pairs(mod_data[mod_type] or {}) do
				local cat_key = normalize_category_for_query_mods(item_category, entry)
				if entry[cat_key] ~= nil and entry.tradeMod and entry.tradeMod.id and not included[entry.tradeMod.id] then
					included[entry.tradeMod.id] = true
					local text = entry.tradeMod.text:gsub("(%a+) Passive Skills in Radius also grant ", "%1: ")
					t_insert(mods, {
						id = entry.tradeMod.id,
						text = text,
						mod_type = mod_type,
					})
				end
			end
		end

		for _, entry in ipairs(tradeHelpers.getTradeStats() or {}) do
			if entry.id == "pseudo" then
				for _, stat in ipairs(entry.entries or {}) do
					local ignore = false
					for _, pat in ipairs(IGNORED_PSEUDO) do
						if stat.id:find(pat) then
							ignore = true
							break
						end
					end
					if not ignore and not included[stat.id] then
						included[stat.id] = true
						t_insert(mods, {
							id = stat.id,
							text = stat.text,
							mod_type = "Pseudo",
						})
					end
				end
			end
		end

		t_sort(mods, function(a, b)
			if a.text == b.text then
				return a.id < b.id
			end
			return a.text < b.text
		end)
		return { mods = mods, item_category = item_category }
	end)
end

function M.generate_query(params)
	local mod_data = get_query_mods()
	local slot, phys_slot, existing_item = resolve_slot_and_item(params.slot_name, params.node_id)
	return with_temporary_baseline(slot, phys_slot, existing_item, params.baseline_item_raw, true, function(active_item)
		local jewel_type = tostring(params.jewel_type or "Base")
		local item_category_q, item_category = resolve_category(phys_slot, active_item, jewel_type)
		if not item_category or not item_category_q then
			error({ code = "SLOT_UNSUPPORTED", message = "Slot is not supported for trade upgrade search: " .. tostring(phys_slot) })
		end

		local stat_weights = resolve_stat_weights(params.stat_weights)
		local test_item_type = active_item and active_item.baseName or "Diamond"
		local item_raw_str = "Rarity: RARE\nStat Tester\n" .. test_item_type
		if jewel_type == "Radius" then
			item_raw_str = "Rarity: RARE\nStat Tester\nTime-Lost Sapphire\nRadius: Small\nImplicits: 0"
		end
		local test_item = parse_item_raw(item_raw_str)

		local calc_func, base_output = build.calcsTab:GetMiscCalculator()
		local base_item_output = calc_func({ repSlotName = phys_slot, repItem = test_item })
		local base_stat_value = weighted_ratio_outputs(base_output, base_item_output, stat_weights) * 1000

		local mod_weights = {}
		local already_weighted = {}
		local affix_quality = (main and main.defaultItemAffixQuality) or 0.5

		local function generate_weights(mods_to_test)
			for _, entry in pairs(mods_to_test or {}) do
				local range = entry[item_category]
				if range ~= nil and entry.tradeMod and not already_weighted[entry.tradeMod.id] then
					local trade_mod_value = m_ceil((range.max - range.min) * affix_quality + range.min)
					if trade_mod_value ~= 0 then
						local mod_value = trade_mod_value
						local mod_line
						local sc = entry.specialCaseData or {}
						if (mod_value == 1 or mod_value == -1) and sc.overrideModLineSingular ~= nil then
							mod_line = sc.overrideModLineSingular
						elseif (mod_value ~= 1 and mod_value ~= -1) and sc.overrideModLinePlural ~= nil then
							mod_line = sc.overrideModLinePlural
						elseif sc.overrideModLine ~= nil then
							mod_line = sc.overrideModLine
						else
							mod_line = entry.tradeMod.text
						end

						if entry.invertOnNegative and mod_value < 0 then
							mod_line = swap_inverse(mod_line)
							mod_value = -1 * mod_value
						end

						if mod_line:find("+#") and mod_value >= 0 then
							mod_line = mod_line:gsub("#", mod_value)
						elseif entry.usePositiveSign and mod_value >= 0 then
							mod_line = mod_line:gsub("#", "+" .. tostring(mod_value))
						else
							mod_line = mod_line:gsub("+?#", mod_value)
						end
						mod_line = mod_line:gsub("%(Local%)", "")

						test_item.explicitModLines[1] = { line = mod_line, custom = true }
						test_item:BuildAndParseRaw()

						local output = calc_func({ repSlotName = phys_slot, repItem = test_item })
						local mean_diff = weighted_ratio_outputs(base_output, output, stat_weights) * 1000 - base_stat_value
						if mean_diff > 0.01 then
							t_insert(mod_weights, {
								tradeModId = entry.tradeMod.id,
								text = entry.tradeMod.text,
								modType = entry.tradeMod.type or "explicit",
								weight = sanitize_number(mean_diff / trade_mod_value),
								meanStatDiff = sanitize_number(mean_diff),
							})
						end
					end
					already_weighted[entry.tradeMod.id] = true
				end
			end
		end

		if jewel_type == "Radius" then
			local radius_mods = {}
			for k, v in pairs(mod_data["Explicit"] or {}) do
				if v.RadiusJewel then
					radius_mods[k] = v
				end
			end
			generate_weights(radius_mods)
		else
			generate_weights(mod_data["Explicit"])
		end
		generate_weights(mod_data["Implicit"])
		if params.include_corrupted ~= false then
			generate_weights(mod_data["Corrupted"])
		end
		if params.include_runes == true then
			generate_weights(mod_data["Rune"])
		end

		-- Baseline diff of currently active item without anoint/enchant (PoB2 FinishQuery lines 929-943)
		test_item.explicitModLines = {}
		if active_item then
			for _, ml in ipairs(active_item.explicitModLines or {}) do
				t_insert(test_item.explicitModLines, ml)
			end
			for _, ml in ipairs(active_item.implicitModLines or {}) do
				t_insert(test_item.explicitModLines, ml)
			end
		end
		test_item:BuildAndParseRaw()
		local original_output = active_item and calc_func({ repSlotName = phys_slot, repItem = test_item }) or base_output
		local current_stat_diff = weighted_ratio_outputs(base_output, original_output, stat_weights) * 1000 - base_stat_value

		t_sort(mod_weights, function(a, b)
			if a.meanStatDiff == b.meanStatDiff then
				return m_abs(a.weight) > m_abs(b.weight)
			end
			return a.meanStatDiff > b.meanStatDiff
		end)

		local min_weight = current_stat_diff * 0.5
		if type(params.min_weight) == "number" then
			min_weight = params.min_weight
		end
		if min_weight < 0 then
			min_weight = 0
		end

		local trade_type = tostring(params.trade_type or "securable")
		local required_mods = type(params.required_mods) == "table" and params.required_mods or {}
		local blocked_mods = type(params.blocked_mods) == "table" and params.blocked_mods or {}

		local unique_target = unique_search_target(params.only_unique, active_item)

		local function build_base_filters()
			local filters = {
				type_filters = {
					filters = {
						category = { option = item_category_q },
						rarity = { option = search_rarity(unique_target) },
					},
				},
			}
			local budget = 200 - 54 - 4 - 4
			if unique_target then
				budget = budget - 4
			end
			if params.include_mirrored ~= true then
				budget = budget - 3
				filters.misc_filters = {
					disabled = false,
					filters = {
						mirrored = { option = "false" },
					},
				}
			end
			-- A chosen currency filters on its own (e.g. only Chaos Orb listings, no limit), with or without a max price.
			local has_max_price = type(params.max_price) == "number" and params.max_price > 0
			local has_price_type = type(params.max_price_type) == "string" and params.max_price_type ~= ""
			if has_max_price or has_price_type then
				budget = budget - 3
				local price_filter = {}
				if has_max_price then
					price_filter.max = params.max_price
				end
				if has_price_type then
					price_filter.option = params.max_price_type
				end
				filters.trade_filters = {
					filters = {
						price = price_filter,
					},
				}
			end
			if type(params.max_level) == "number" and params.max_level > 0 then
				budget = budget - 3
				filters.req_filters = {
					disabled = false,
					filters = {
						lvl = { max = m_floor(params.max_level) },
					},
				}
			end
			if type(params.sockets) == "number" and params.sockets > 0 then
				budget = budget - 3
				filters.equipment_filters = {
					disabled = false,
					filters = {
						rune_sockets = { min = m_floor(params.sockets) },
					},
				}
			end
			return filters, budget
		end

		local filters, complexity_budget = build_base_filters()
		local and_filters = {}
		local not_filters = {}
		for _, entry in ipairs(required_mods) do
			local id = tostring(entry.id or entry.tradeId or "")
			if id ~= "" then
				complexity_budget = complexity_budget - 4
				local val = {}
				if type(entry.min) == "number" then val.min = entry.min
				elseif type(entry.value) == "number" then val.min = entry.value end
				t_insert(and_filters, { id = id, value = val })
			end
		end
		for _, entry in ipairs(blocked_mods) do
			local id = tostring(entry.id or entry.tradeId or "")
			if id ~= "" then
				complexity_budget = complexity_budget - 4
				local val = {}
				if type(entry.min) == "number" then val.min = entry.min
				elseif type(entry.value) == "number" then val.min = entry.value end
				t_insert(not_filters, { id = id, value = val })
			end
		end

		local weight_filters = {}
		for _, entry in ipairs(mod_weights) do
			if complexity_budget < 8 then
				break
			end
			complexity_budget = complexity_budget - 4
			t_insert(weight_filters, {
				id = entry.tradeModId,
				value = { weight = entry.weight },
			})
		end

		if #weight_filters == 0 and #and_filters == 0 then
			error({ code = "NO_MODS", message = "Could not generate search, found no positive-weight modifiers for this build/slot." })
		end

		local full_query = {
			status = { option = trade_type },
			stats = {
				{ type = "weight", value = { min = min_weight }, filters = weight_filters },
				{ type = "and", filters = and_filters },
				{ type = "not", filters = not_filters },
			},
			filters = filters,
		}

		local is_weapon = is_weapon_category(item_category_q)
		local anon_filters = build_base_filters()
		local anon_query
		local anon_sort
		local anon_weight_count = 0
		local anon_included_ids = {}
		if is_weapon then
			-- Anonymous weapon fallback: order by native weapon DPS descending (never by price)
			local anon_stats = {}
			if #and_filters > 0 then
				t_insert(anon_stats, { type = "and", filters = and_filters })
			else
				t_insert(anon_stats, { type = "and", filters = {} })
			end
			if #not_filters > 0 then
				t_insert(anon_stats, { type = "not", filters = not_filters })
			end
			anon_query = {
				status = { option = trade_type },
				stats = anon_stats,
				filters = anon_filters,
			}
			anon_sort = { dps = "desc" }
		else
			-- Anonymous non-weapon fallback: top 12 weighted mods by impact in a `count` group within GGG public complexity budget
			local anon_candidates = {}
			for _, w in ipairs(mod_weights) do
				if m_abs(w.weight) > 1e-4 and w.meanStatDiff > 0.01 and w.tradeModId and w.tradeModId ~= "" then
					t_insert(anon_candidates, w)
				end
			end
			t_sort(anon_candidates, function(a, b)
				if a.meanStatDiff == b.meanStatDiff then
					return m_abs(a.weight) > m_abs(b.weight)
				end
				return a.meanStatDiff > b.meanStatDiff
			end)

			local max_anon_weights = m_max(1, m_min(12, 12 - #and_filters - #not_filters))
			local anon_count_filters = {}
			local seen_anon = {}
			for _, w in ipairs(anon_candidates) do
				if #anon_count_filters >= max_anon_weights then
					break
				end
				if not seen_anon[w.tradeModId] then
					seen_anon[w.tradeModId] = true
					anon_included_ids[w.tradeModId] = true
					t_insert(anon_count_filters, { id = w.tradeModId })
				end
			end
			anon_weight_count = #anon_count_filters

			local min_match = item_category_q:find("^jewel") and 2 or 3
			min_match = m_max(1, m_min(min_match, anon_weight_count))

			local anon_stats = {
				{ type = "count", value = { min = min_match }, filters = anon_count_filters },
			}
			if #and_filters > 0 then
				t_insert(anon_stats, { type = "and", filters = and_filters })
			end
			if #not_filters > 0 then
				t_insert(anon_stats, { type = "not", filters = not_filters })
			end

			local top_sort_id = nil
			for _, f in ipairs(anon_count_filters) do
				if tostring(f.id):find("^explicit%.") then
					top_sort_id = f.id
					break
				end
			end
			if not top_sort_id and anon_count_filters[1] then
				top_sort_id = anon_count_filters[1].id
			end

			anon_query = {
				status = { option = trade_type },
				stats = anon_stats,
				filters = anon_filters,
			}
			anon_sort = top_sort_id and { ["stat." .. top_sort_id] = "desc" } or { price = "asc" }
		end

		apply_unique_target(full_query, unique_target)
		apply_unique_target(anon_query, unique_target)

		local preview_weights = {}
		local full_limit = #weight_filters
		for i = 1, m_min(45, #mod_weights) do
			local w = mod_weights[i]
			t_insert(preview_weights, {
				id = w.tradeModId,
				text = w.text,
				mod_type = w.modType,
				weight = w.weight,
				mean_stat_diff = w.meanStatDiff,
				included_in_full = i <= full_limit,
				included_in_anon = (not is_weapon) and (anon_included_ids[w.tradeModId] == true),
			})
		end

		local league = tostring(params.league or "Standard")
		return {
			slot_name = phys_slot,
			category_query = item_category_q,
			item_category = item_category,
			is_weapon = is_weapon,
			min_weight = sanitize_number(min_weight),
			current_stat_diff = sanitize_number(current_stat_diff),
			full_filter_count = #weight_filters,
			anon_filter_count = anon_weight_count,
			equipped_item = build_item_summary(active_item),
			post_body = {
				query = full_query,
				sort = { ["statgroup.0"] = "desc" },
			},
			anonymous_post_body = {
				query = anon_query,
				sort = anon_sort,
			},
			full_trade_url = encode_trade_url(league, { query = full_query, sort = { ["statgroup.0"] = "desc" } }),
			mod_weights = preview_weights,
		}
	end)
end

local function append_mod_entries(dst, list, prefix)
	if type(list) ~= "table" then
		return
	end
	for _, mod_line in ipairs(list) do
		if type(mod_line) == "string" then
			t_insert(dst, (prefix or "") .. escapeGGGString(mod_line))
		elseif type(mod_line) == "table" then
			local s = prefix or ""
			for flag_name, flag in pairs(mod_line.flags or {}) do
				if flag then
					s = s .. s_format("{%s}", flag_name)
				end
			end
			local desc = mod_line.description or mod_line.text or ""
			if desc ~= "" then
				t_insert(dst, s .. escapeGGGString(desc))
			end
		end
	end
end

local function trade_entry_to_raw(trade_entry)
	local item = trade_entry.item or {}
	local spirit, armour, evasion, es, charm_slots, quality, radius, limit

	if type(item.properties) == "table" then
		for _, prop in ipairs(item.properties) do
			local name = escapeGGGString(prop.name or "")
			local val = prop.values and prop.values[1] and prop.values[1][1]
			if val ~= nil then
				if name == "Armour" then
					armour = val
				elseif name == "Evasion Rating" then
					evasion = val
				elseif name == "Energy Shield" then
					es = val
				elseif name == "Quality" then
					quality = tostring(val):sub(2, -2)
				elseif name == "Spirit" then
					spirit = val
				elseif name == "Charm Slots" then
					charm_slots = val
				elseif name == "Radius" then
					radius = val
				elseif name == "Limited to" then
					limit = val
				end
			end
		end
	end

	local raw_lines = {}
	t_insert(raw_lines, "Rarity: " .. tostring(item.rarity or "RARE"))
	if item.name and item.name ~= "" then
		t_insert(raw_lines, item.name)
	end
	t_insert(raw_lines, item.typeLine or item.baseType or "")

	if charm_slots then t_insert(raw_lines, "Charm Slots: " .. tostring(charm_slots)) end
	if spirit then t_insert(raw_lines, "Spirit: " .. tostring(spirit)) end
	if armour then t_insert(raw_lines, "Armour: " .. tostring(armour)) end
	if evasion then t_insert(raw_lines, "Evasion: " .. tostring(evasion)) end
	if es then t_insert(raw_lines, "Energy Shield: " .. tostring(es)) end
	if item.ilvl then t_insert(raw_lines, "Item Level: " .. tostring(item.ilvl)) end
	if quality and quality ~= "" then t_insert(raw_lines, "Quality: " .. tostring(quality)) end

	if type(item.sockets) == "table" and #item.sockets > 0 then
		local parts = {}
		for _ = 1, #item.sockets do
			t_insert(parts, "S")
		end
		t_insert(raw_lines, "Sockets: " .. table.concat(parts, " "))
	end

	if type(item.requirements) == "table" then
		for _, req in ipairs(item.requirements) do
			if req.name == "Level" and req.values and req.values[1] and req.values[1][1] then
				t_insert(raw_lines, "LevelReq: " .. tostring(req.values[1][1]))
			end
		end
	end

	if radius then t_insert(raw_lines, "Radius: " .. tostring(radius)) end
	if limit then t_insert(raw_lines, "Limited to: " .. tostring(limit)) end

	local enchant_mods = item.enchantMods or {}
	local rune_mods = item.runeMods or {}
	local implicit_mods = item.implicitMods or {}
	t_insert(raw_lines, "Implicits: " .. tostring(#enchant_mods + #rune_mods + #implicit_mods))

	append_mod_entries(raw_lines, enchant_mods, "{enchant}")
	append_mod_entries(raw_lines, rune_mods, "{enchant}{rune}")
	append_mod_entries(raw_lines, implicit_mods, "")

	-- Support both PoE2 nested flags inside explicitMods and separate arrays if returned
	if type(item.explicitMods) == "table" and #item.explicitMods > 0 then
		append_mod_entries(raw_lines, item.explicitMods, "")
	else
		append_mod_entries(raw_lines, item.fracturedMods, "{fractured}")
		append_mod_entries(raw_lines, item.desecratedMods, "{desecrated}")
		append_mod_entries(raw_lines, item.craftedMods, "{crafted}")
	end

	if item.mirrored then t_insert(raw_lines, "Mirrored") end
	if item.doubleCorrupted then
		t_insert(raw_lines, "Twice Corrupted")
	elseif item.corrupted then
		t_insert(raw_lines, "Corrupted")
	end
	if item.sanctified then t_insert(raw_lines, "Sanctified") end

	local pseudo_mod = item.pseudoMods and item.pseudoMods[1]
	local pseudo_line = type(pseudo_mod) == "table" and (pseudo_mod.description or "") or tostring(pseudo_mod or "")
	local weight_str = pseudo_line:match("Sum: (.+)") or "0"
	local listing = trade_entry.listing or {}
	local price = listing.price or {}
	local account = listing.account or {}

	return {
		id = trade_entry.id or "",
		amount = price.amount,
		currency = price.currency,
		price_type = price.type or "",
		whisper = listing.whisper or "",
		hideout_token = type(listing.hideout_token) == "string" and listing.hideout_token or "",
		trader = account.name or "",
		indexed = listing.indexed or "",
		weight = tonumber(weight_str) or 0,
		item_string = table.concat(raw_lines, "\n"),
		api_item = item,
	}
end

-- card tiers: begin
-- "[Resistances|Cold Resistance]" -> "Cold Resistance", "[Spirit]" -> "Spirit".
local function plain_trade_text(s)
	local out = tostring(s or ""):gsub("%[[^%]|]*|([^%]]*)%]", "%1"):gsub("%[([^%]]*)%]", "%1")
	return out
end

local function tier_key(s)
	local out = plain_trade_text(s):lower():gsub("%s+", " "):gsub("^ ", ""):gsub(" $", "")
	return out
end

local TIER_LISTS = { "explicitMods", "fracturedMods", "desecratedMods", "mutatedMods", "craftedMods" }

-- Trade listings tag each mod with its tier ("P2", "S1"); PoB's mod lines keep only the text.
local function tiers_by_text(api_item)
	local out = {}
	if type(api_item) ~= "table" then
		return out
	end
	for _, key in ipairs(TIER_LISTS) do
		for _, m in ipairs(type(api_item[key]) == "table" and api_item[key] or {}) do
			local tiers = {}
			for _, x in ipairs(type(m) == "table" and type(m.mods) == "table" and m.mods or {}) do
				if type(x) == "table" and type(x.tier) == "string" and x.tier ~= "" then
					table.insert(tiers, x.tier)
				end
			end
			if #tiers > 0 then
				for line in tostring(m.description or m.text or ""):gmatch("[^\n]+") do
					out[tier_key(line)] = table.concat(tiers, " + ")
				end
			end
		end
	end
	return out
end
-- card tiers: end

local function build_item_card(parsed_item, api_item)
	local props = {}
	local wd = parsed_item.weaponData and parsed_item.weaponData[1]
	if wd then
		local phys_min = wd.PhysicalMin or 0
		local phys_max = wd.PhysicalMax or 0
		if phys_max > 0 then
			t_insert(props, {
				label = "Physical Damage",
				value = s_format("%d-%d (%.1f DPS)", m_floor(phys_min + 0.5), m_floor(phys_max + 0.5), wd.PhysicalDPS or 0),
			})
		end
		if (wd.ElementalDPS or 0) > 0 then
			t_insert(props, {
				label = "Elemental DPS",
				value = s_format("%.1f", wd.ElementalDPS),
			})
		end
		if (wd.ChaosDPS or 0) > 0 then
			t_insert(props, {
				label = "Chaos DPS",
				value = s_format("%.1f", wd.ChaosDPS),
			})
		end
		if (wd.TotalDPS or 0) > 0 then
			t_insert(props, { label = "Total DPS", value = s_format("%.1f", wd.TotalDPS), highlight = true })
		end
		if (wd.CritChance or 0) > 0 then
			t_insert(props, { label = "Critical Hit Chance", value = s_format("%.2f%%", wd.CritChance) })
		end
		if (wd.AttackRate or 0) > 0 then
			t_insert(props, { label = "Attacks per Second", value = s_format("%.2f", wd.AttackRate) })
		end
		if (wd.ReloadTime or 0) > 0 then
			t_insert(props, { label = "Reload Time", value = s_format("%.2fs", wd.ReloadTime) })
		end
	end
	local ad = parsed_item.armourData
	if ad then
		if (ad.Armour or 0) > 0 then t_insert(props, { label = "Armour", value = tostring(ad.Armour) }) end
		if (ad.Evasion or 0) > 0 then t_insert(props, { label = "Evasion Rating", value = tostring(ad.Evasion) }) end
		if (ad.EnergyShield or 0) > 0 then t_insert(props, { label = "Energy Shield", value = tostring(ad.EnergyShield) }) end
		if (ad.Ward or 0) > 0 then t_insert(props, { label = "Ward", value = tostring(ad.Ward) }) end
		if (ad.BlockChance or 0) > 0 then t_insert(props, { label = "Block", value = s_format("%d%%", ad.BlockChance) }) end
	end
	if (parsed_item.spiritValue or 0) > 0 then
		t_insert(props, { label = "Spirit", value = tostring(parsed_item.spiritValue) })
	end
	if (parsed_item.quality or 0) > 0 then
		t_insert(props, { label = "Quality", value = s_format("+%d%%", parsed_item.quality) })
	end

	local reqs = {}
	if type(api_item.requirements) == "table" then
		for _, r in ipairs(api_item.requirements) do
			local v = r.values and r.values[1] and r.values[1][1]
			if r.name and v then
				t_insert(reqs, tostring(r.name) .. " " .. tostring(v))
			end
		end
	end

	local function mod_lines_text(list, tiers)
		local out = {}
		for _, ml in ipairs(list or {}) do
			if ml and ml.line and ml.line ~= "" then
				local text = strip_pob_colors(ml.line)
				t_insert(out, {
					text = text,
					crafted = ml.crafted and true or false,
					fractured = ml.fractured and true or false,
					desecrated = ml.desecrated and true or false,
					tier = tiers and tiers[tier_key(text)] or nil,
				})
			end
		end
		return out
	end

	local icon = ""
	if type(api_item.icon) == "string" and api_item.icon:sub(1, 23) == "https://web.poecdn.com/" then
		icon = api_item.icon
	end

	local sockets_count = type(parsed_item.sockets) == "table" and #parsed_item.sockets or 0

	return {
		name = parsed_item.title or parsed_item.name or "",
		base_name = parsed_item.baseName or "",
		type = parsed_item.type or "",
		rarity = tostring(parsed_item.rarity or "RARE"):lower(),
		icon = icon,
		ilvl = api_item.ilvl or parsed_item.itemLevel or nil,
		sockets = sockets_count,
		properties = props,
		requirements = table.concat(reqs, ", "),
		enchant_mods = mod_lines_text(parsed_item.enchantModLines),
		rune_mods = mod_lines_text(parsed_item.runeModLines),
		implicit_mods = mod_lines_text(parsed_item.implicitModLines),
		explicit_mods = mod_lines_text(parsed_item.explicitModLines, tiers_by_text(api_item)),
		corrupted = parsed_item.corrupted and true or false,
		mirrored = parsed_item.mirrored and true or false,
		sanctified = parsed_item.sanctified and true or false,
	}
end

local function build_exact_search_url(entry, parsed_item, last_query, league)
	-- The site's ?q= wants the whole search body ({ query = ..., sort = ... }), like PoB's own "Search" button.
	local body = nil
	if type(last_query) == "table" then
		body = copyTable(last_query, true)
		if type(body.query) ~= "table" then
			body = { query = body }
		end
	end
	if type(body) ~= "table" then
		body = { query = { status = { option = "any" }, stats = { { type = "and", filters = {} } }, filters = {} } }
	end
	local q_obj = body.query

	local used_weight = false
	if type(q_obj.stats) == "table" and q_obj.stats[1] and q_obj.stats[1].type == "weight" and entry.weight and entry.weight > 0 then
		q_obj.stats[1].value = {
			min = floor(entry.weight, 1) - 1,
			max = round(entry.weight, 1) + 1,
		}
		used_weight = true
	end

	q_obj.filters = q_obj.filters or {}
	q_obj.filters.trade_filters = q_obj.filters.trade_filters or {}
	q_obj.filters.trade_filters.filters = q_obj.filters.trade_filters.filters or {}
	if entry.trader and entry.trader ~= "" then
		q_obj.filters.trade_filters.filters.account = { input = entry.trader }
	end

	if not used_weight then
		-- Anonymous exact fallback: filter by base type + trader account + exact price + ilvl
		if parsed_item.baseName and parsed_item.baseName ~= "" then
			q_obj.type = parsed_item.baseName
		end
		if parsed_item.rarity == "UNIQUE" and parsed_item.title and parsed_item.title ~= "" then
			q_obj.name = parsed_item.title
		end
		if entry.currency and entry.amount then
			q_obj.filters.trade_filters.filters.price = {
				option = entry.currency,
				min = entry.amount,
				max = entry.amount,
			}
		end
		if entry.api_item and entry.api_item.ilvl then
			q_obj.filters.type_filters = q_obj.filters.type_filters or { filters = {} }
			q_obj.filters.type_filters.filters = q_obj.filters.type_filters.filters or {}
			q_obj.filters.type_filters.filters.ilvl = {
				min = entry.api_item.ilvl,
				max = entry.api_item.ilvl,
			}
		end
	end

	return encode_trade_url(league, body) or ""
end

local function convert_price_to_divines(currency, amount, rates)
	if type(amount) ~= "number" or amount <= 0 or type(currency) ~= "string" then
		return nil
	end
	if currency == "divine" then
		return amount
	end
	if type(rates) == "table" and type(rates[currency]) == "number" and rates[currency] > 0 then
		return amount * rates[currency]
	end
	return nil
end

function M.evaluate_results(params)
	local slot, phys_slot, existing_item, nid = resolve_slot_and_item(params.slot_name, params.node_id)
	return with_temporary_baseline(slot, phys_slot, existing_item, params.baseline_item_raw, true, function(active_item)
		local it = build.itemsTab
		local listings = type(params.listings) == "table" and params.listings or {}
		local stat_weights = resolve_stat_weights(params.stat_weights)
		-- Default: the listing as sold (same as the in-game card); "Copy Current" is PoB2's trade-search default.
		local augment_behaviour = tostring(params.augment_behaviour or "Keep")
		local anoint_behaviour = tostring(params.anoint_behaviour or "Keep")
		local league = tostring(params.league or "Standard")
		local rates = type(params.currency_rates) == "table" and params.currency_rates or nil

		local calc_func, base_output = build.calcsTab:GetMiscCalculator()
		local base_dps = num(base_output.FullDPS)
		if base_dps == 0 then
			base_dps = num(base_output.CombinedDPS)
		end
		if base_dps == 0 then
			base_dps = num(base_output.TotalDPS)
		end
		local base_ehp = num(base_output.TotalEHP)

		local evaluated = {}
		local filtered_out = 0

		for _, trade_entry in ipairs(listings) do
			if type(trade_entry) == "table" and type(trade_entry.item) == "table" then
				local raw_entry = trade_entry_to_raw(trade_entry)
				local ok_parse, item = pcall(function() return parse_item_raw(raw_entry.item_string) end)
				if not ok_parse or not item or not item.base or not it:IsItemValidForSlot(item, phys_slot) then
					filtered_out = filtered_out + 1
				else
					-- Apply Rune & Anoint behaviour matching PoB2 TradeQuery.lua lines 1155-1183
					local saved_enchants = copyTable(item.enchantModLines or {}, true)
					if augment_behaviour == "Copy Current" or anoint_behaviour == "Copy Current" then
						if item.base and item.type then
							pcall(function()
								it:CopyAnointsAndAugments(item, augment_behaviour == "Copy Current", true, phys_slot)
							end)
						end
					end
					if augment_behaviour == "Remove" and item.runes and it.GetValidRunesForItem then
						pcall(function()
							local valid_runes = it:GetValidRunesForItem(item)
							for r_idx = 1, #item.runes do
								if not it:IsSocketBoundRune(item, item.runes[r_idx], valid_runes) then
									item.runes[r_idx] = "None"
								end
							end
							item:UpdateRunes()
						end)
					end
					if anoint_behaviour == "Keep" then
						item.enchantModLines = saved_enchants
					elseif anoint_behaviour == "Remove" then
						item.enchantModLines = {}
					end
					local final_raw = item:BuildRaw()
					item = parse_item_raw(final_raw)

					local new_output
					if nid and params.is_megalomaniac then
						local added_nodes = {}
						for node_name in (final_raw .. "\r\n"):gmatch("Allocates (.-)\r?\n") do
							local node = build.spec.tree.notableMap[node_name:lower()]
							if node and node.recipes ~= nil then
								added_nodes[node] = true
							end
						end
						new_output = calc_func({ addNodes = added_nodes })
					else
						new_output = calc_func({ repSlotName = phys_slot, repItem = item })
					end

					local stat_value = weighted_ratio_outputs(base_output, new_output, stat_weights)
					local stat_details = compute_stat_details(base_output, new_output, stat_weights)
					local score_percent = get_result_score_percent(stat_details)

					local new_dps = num(new_output.FullDPS)
					if new_dps == 0 then new_dps = num(new_output.CombinedDPS) end
					if new_dps == 0 then new_dps = num(new_output.TotalDPS) end
					local dps_delta = sanitize_number(new_dps - base_dps)
					local dps_pct = base_dps > 0 and sanitize_number((new_dps / base_dps - 1) * 100) or 0

					local new_ehp = num(new_output.TotalEHP)
					local ehp_delta = sanitize_number(new_ehp - base_ehp)
					local ehp_pct = base_ehp > 0 and sanitize_number((new_ehp / base_ehp - 1) * 100) or 0

					local compare_lines = {}
					local collector = {
						AddLine = function(_self, _size, text)
							local raw_txt = tostring(text or "")
							local clean = strip_pob_colors(raw_txt):gsub("^%s+", ""):gsub("%s+$", "")
							if clean ~= "" then
								t_insert(compare_lines, {
									text = clean,
									tone = parse_trade_color_tone(raw_txt),
								})
							end
						end,
						AddSeparator = function() end,
					}
					pcall(function()
						build:AddStatComparesToTooltip(collector, base_output, new_output, "")
					end)

					local price_div = convert_price_to_divines(raw_entry.currency, raw_entry.amount, rates)
					local exact_url = build_exact_search_url(raw_entry, item, params.last_query, league)

					local display_name = (item.title or item.name or item.baseName or ""):gsub("^%s+", ""):gsub("%s+$", "")
					local price_label = (raw_entry.amount and raw_entry.currency)
						and (tostring(raw_entry.amount) .. " " .. tostring(raw_entry.currency))
						or ""

					t_insert(evaluated, {
						id = raw_entry.id,
						name = display_name,
						base_name = item.baseName or "",
						rarity = tostring(item.rarity or "RARE"):lower(),
						price_amount = raw_entry.amount,
						price_currency = raw_entry.currency,
						price_label = price_label,
						price_div = price_div,
						price_type = raw_entry.price_type,
						whisper = raw_entry.whisper,
						hideout_token = raw_entry.hideout_token,
						trader = raw_entry.trader,
						indexed = raw_entry.indexed,
						trade_weight = raw_entry.weight,
						stat_value = stat_value,
						score_percent = score_percent,
						dps_delta = dps_delta,
						dps_pct = dps_pct,
						ehp_delta = ehp_delta,
						ehp_pct = ehp_pct,
						stat_details = stat_details,
						compare_lines = compare_lines,
						card = build_item_card(item, raw_entry.api_item),
						item_raw = final_raw,
						exact_search_url = exact_url,
					})
				end
			end
		end

		t_sort(evaluated, function(a, b)
			return a.stat_value > b.stat_value
		end)

		return {
			slot_name = phys_slot,
			equipped_label = active_item and ((active_item.title or active_item.name or "") .. (active_item.baseName and active_item.baseName ~= "" and (", " .. active_item.baseName) or "")) or "",
			evaluated_count = #evaluated,
			filtered_out_count = filtered_out,
			items = evaluated,
		}
	end)
end

function M.parse_url(params)
	local url = tostring(params.url or ""):gsub("^%s+", ""):gsub("%s+$", "")
	local subpath = url:match("https?://[^/]+/trade2?/search/(.+)$") or url:match("https?://[^/]+/%a%a/trade/search/(.+)$")
	if not subpath then
		error({ code = "INVALID_URL", message = "Invalid PoE2 trade search URL." })
	end
	local path_only, query_part = subpath:match("^([^?]+)%?(.*)$")
	if not path_only then
		path_only = subpath
	end
	local paths = {}
	for p in path_only:gmatch("[^/]+") do
		t_insert(paths, p)
	end
	local league
	local json_str
	local q_param = query_part and query_part:match("q=([^&]+)")
	if q_param then
		if #paths < 1 or #paths > 2 then
			error({ code = "INVALID_URL", message = "Invalid PoE2 trade search URL path." })
		end
		league = paths[#paths]
		json_str = url_decode_str(q_param)
	else
		if #paths < 2 or #paths > 3 then
			error({ code = "INVALID_URL", message = "Invalid PoE2 trade search URL path." })
		end
		league = paths[#paths - 1]
		local query_id = paths[#paths]
		if tradeHelpers and type(tradeHelpers.B64GzipDecode) == "function" then
			json_str = tradeHelpers.B64GzipDecode(query_id)
		end
	end
	if not json_str or json_str == "" then
		error({ code = "INVALID_URL", message = "URL query payload could not be decoded (paste a ?q= or encoded query URL)." })
	end
	local decoded = dkjson.decode(json_str)
	if type(decoded) == "table" and type(decoded.query) == "table" then
		decoded = decoded.query
	end
	if type(decoded) ~= "table" or type(decoded.stats) ~= "table" or type(decoded.stats[1]) ~= "table" then
		error({ code = "INVALID_URL", message = "Decoded URL query is malformed." })
	end
	local weight_idx
	for i, grp in ipairs(decoded.stats) do
		if type(grp) ~= "table" or type(grp.type) ~= "string" then
			error({ code = "INVALID_URL", message = "Decoded URL stats group is malformed." })
		end
		if grp.type == "weight" and not weight_idx then
			weight_idx = i
		end
	end
	local sort_obj = { price = "asc" }
	if weight_idx then
		decoded.stats[1], decoded.stats[weight_idx] = decoded.stats[weight_idx], decoded.stats[1]
		sort_obj = { ["statgroup.0"] = "desc" }
	end
	return {
		league = league,
		post_body = {
			query = decoded,
			sort = sort_obj,
		},
		has_weight = weight_idx ~= nil,
	}
end

-- PoB's tooltip comparison for one item in one slot; read-only (GetMiscCalculator works on a copy).
function M.compare_lines(params)
	local raw = tostring(params.item_raw or "")
	local slot_name = tostring(params.slot_name or "")
	local node_id = slot_name:match("^Jewel (%d+)$")
	local _, phys_slot = resolve_slot_and_item(node_id and nil or slot_name, node_id)
	local ok_parse, item = pcall(function() return parse_item_raw(raw) end)
	if not ok_parse or not item or not item.base then
		return { lines = {} }
	end
	local calc_func, base_output = build.calcsTab:GetMiscCalculator()
	local new_output = calc_func({ repSlotName = phys_slot, repItem = item })
	local lines = {}
	local collector = {
		AddLine = function(_self, _size, text)
			local raw_txt = tostring(text or "")
			local clean = strip_pob_colors(raw_txt):gsub("^%s+", ""):gsub("%s+$", "")
			if clean ~= "" then
				t_insert(lines, { text = clean, tone = parse_trade_color_tone(raw_txt) })
			end
		end,
		AddSeparator = function() end,
	}
	pcall(function()
		build:AddStatComparesToTooltip(collector, base_output, new_output, "")
	end)
	return { lines = lines }
end

function M.handle_json(json_text)
	local req = dkjson.decode(json_text)
	local ok, result = xpcall(function()
		local method = req and req.method
		local params = (req and req.params) or {}
		if method == "get_meta" then return M.get_meta(params) end
		if method == "detect_slot_for_item" then return M.detect_slot_for_item(params) end
		if method == "list_slot_mods" then return M.list_slot_mods(params) end
		if method == "generate_query" then return M.generate_query(params) end
		if method == "evaluate_results" then return M.evaluate_results(params) end
		if method == "parse_url" then return M.parse_url(params) end
		if method == "compare_lines" then return M.compare_lines(params) end
		error({ code = "UNKNOWN_TRADER_METHOD", message = "Unknown trader method: " .. tostring(method) })
	end, function(err)
		if type(err) == "table" and err.code then
			return err
		end
		return { code = "TRADER_LUA_ERROR", message = tostring(err) }
	end)
	if ok then
		return dkjson.encode({ ok = true, result = result })
	end
	return dkjson.encode({ ok = false, error = result })
end

function gde_trader_dispatch(json_text)
	return M.handle_json(json_text)
end

return M
