extends Control

const GOLD := Color("#d6ad55")
const PANEL := Color("#1c2b23")
const BG := Color("#101b16")
const TEXT := Color("#f2f0e8")
const MUTED := Color("#a9b5a8")

const BUILDINGS := {
	"منجم ذهب": {"id":"gold_mine","cost":1500,"production":"gold","amount":150,"interval":5,"max":3},
	"مصنع حديد": {"id":"iron_factory","cost":2000,"production":"iron","amount":180,"interval":5,"max":3},
	"حقل نفط": {"id":"oil_field","cost":5000,"production":"oil","amount":300,"interval":5,"max":3},
	"معسكر جنود": {"id":"soldier_camp","cost":2000,"max":3},
	"مستشفى": {"id":"hospital","cost":2500,"max":3}
}

const UPGRADE_COSTS := {
	"gold_mine":[0,0,0],
	"iron_factory":[0,1500,3000],
	"oil_field":[0,3000,4000],
	"soldier_camp":[0,2000,3000],
	"hospital":[0,3500,5000]
}

const PROVINCES := [
	{"id":"damascus","name":"دمشق","country":"سوريا","x":0,"y":0,"neighbors":["rif_dimashq","homs"]},
	{"id":"rif_dimashq","name":"ريف دمشق","country":"سوريا","x":1,"y":0,"neighbors":["damascus","daraa","homs"]},
	{"id":"daraa","name":"درعا","country":"سوريا","x":0,"y":1,"neighbors":["rif_dimashq","suwayda"]},
	{"id":"suwayda","name":"السويداء","country":"سوريا","x":1,"y":1,"neighbors":["daraa","rif_dimashq"]},
	{"id":"homs","name":"حمص","country":"سوريا","x":2,"y":0,"neighbors":["damascus","rif_dimashq","hama","deir_ezzor"]},
	{"id":"hama","name":"حماة","country":"سوريا","x":2,"y":1,"neighbors":["homs","aleppo","raqqa"]},
	{"id":"aleppo","name":"حلب","country":"سوريا","x":3,"y":0,"neighbors":["hama","raqqa"]},
	{"id":"raqqa","name":"الرقة","country":"سوريا","x":3,"y":1,"neighbors":["hama","aleppo","deir_ezzor","mosul"]},
	{"id":"deir_ezzor","name":"دير الزور","country":"سوريا","x":4,"y":0,"neighbors":["homs","raqqa","mosul"]},
	{"id":"mosul","name":"نينوى","country":"العراق","x":5,"y":0,"neighbors":["deir_ezzor","raqqa","baghdad"]},
	{"id":"baghdad","name":"بغداد","country":"العراق","x":5,"y":1,"neighbors":["mosul","anbar","basra"]},
	{"id":"anbar","name":"الأنبار","country":"العراق","x":4,"y":1,"neighbors":["baghdad","raqqa"]},
	{"id":"basra","name":"البصرة","country":"العراق","x":5,"y":2,"neighbors":["baghdad"]}
]

var provinces: Dictionary = {}
var selected_id := "damascus"
var move_origin := ""
var resources := {"gold":1500,"oil":0,"iron":0}
var elapsed := 0.0
var battle_timer := 0.0
var game_over := false
var status_label: Label
var resource_label: Label
var province_grid: GridContainer
var detail_box: VBoxContainer
var map_buttons: Dictionary = {}

func _ready() -> void:
	_init_world()
	_build_ui()
	_refresh()

func _process(delta: float) -> void:
	if game_over:
		return
	elapsed += delta
	battle_timer += delta
	if elapsed >= 1.0:
		elapsed = 0.0
		_produce_resources()
		_heal_hospitals()
		_refresh_top()
	if battle_timer >= 1.0:
		battle_timer = 0.0
		_resolve_battles()

func _init_world() -> void:
	for p in PROVINCES:
		var owner := "player" if p.country == "سوريا" else "enemy"
		provinces[p.id] = {"id":p.id,"name":p.name,"country":p.country,"owner":owner,"neighbors":p.neighbors,"buildings":[],"units":[],"battle":false}
	provinces["damascus"].units.append(_new_unit(1,"player"))
	provinces["homs"].units.append(_new_unit(1,"player"))
	provinces["baghdad"].units.append(_new_unit(1,"enemy"))
	provinces["mosul"].units.append(_new_unit(1,"enemy"))

func _new_unit(level: int, side: String="player") -> Dictionary:
	var hp := [15,25,35][clampi(level-1,0,2)]
	var dmg := [3,8,15][clampi(level-1,0,2)]
	return {"type":"soldier","level":level,"owner":side,"health":float(hp),"max_health":float(hp),"damage":dmg}

func _build_ui() -> void:
	var root := VBoxContainer.new()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.add_theme_constant_override("separation",10)
	add_child(root)
	var header := PanelContainer.new()
	header.add_theme_stylebox_override("panel",_style(PANEL))
	root.add_child(header)
	var headrow := HBoxContainer.new()
	header.add_child(headrow)
	var title := Label.new()
	title.text = "⚔  GENERALS ARABIA"
	title.add_theme_color_override("font_color",GOLD)
	title.add_theme_font_size_override("font_size",24)
	headrow.add_child(title)
	headrow.add_spacer(false)
	resource_label = Label.new()
	resource_label.add_theme_color_override("font_color",TEXT)
	headrow.add_child(resource_label)
	var body := HBoxContainer.new()
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root.add_child(body)
	var map_panel := PanelContainer.new()
	map_panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	map_panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	map_panel.add_theme_stylebox_override("panel",_style(Color("#17251d")))
	body.add_child(map_panel)
	var map_col := VBoxContainer.new()
	map_panel.add_child(map_col)
	var map_title := Label.new()
	map_title.text = "خريطة العمليات — اضغط على المحافظة"
	map_title.add_theme_color_override("font_color",GOLD)
	map_col.add_child(map_title)
	province_grid = GridContainer.new()
	province_grid.columns = 6
	province_grid.size_flags_vertical = Control.SIZE_EXPAND_FILL
	province_grid.add_theme_constant_override("h_separation",6)
	province_grid.add_theme_constant_override("v_separation",6)
	map_col.add_child(province_grid)
	for p in PROVINCES:
		var b := Button.new()
		b.custom_minimum_size = Vector2(100,86)
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.size_flags_vertical = Control.SIZE_EXPAND_FILL
		b.pressed.connect(_on_province_pressed.bind(p.id))
		province_grid.add_child(b)
		map_buttons[p.id] = b
	var side := PanelContainer.new()
	side.custom_minimum_size.x = 340
	side.add_theme_stylebox_override("panel",_style(PANEL))
	body.add_child(side)
	detail_box = VBoxContainer.new()
	side.add_child(detail_box)
	status_label = Label.new()
	status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	status_label.add_theme_color_override("font_color",GOLD)
	root.add_child(status_label)

func _style(color: Color) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = color
	s.border_color = Color("#52664e")
	s.set_border_width_all(1)
	s.set_corner_radius_all(9)
	s.content_margin_left = 12
	s.content_margin_right = 12
	s.content_margin_top = 10
	s.content_margin_bottom = 10
	return s

func _refresh_top() -> void:
	resource_label.text = "ذهب: %d   |   نفط: %d   |   حديد: %d" % [resources.gold,resources.oil,resources.iron]

func _refresh() -> void:
	_refresh_top()
	for p in PROVINCES:
		var d: Dictionary = provinces[p.id]
		var b: Button = map_buttons[p.id]
		var owner_text := "أنت" if d.owner == "player" else ("الخصم" if d.owner == "enemy" else "محايدة")
		var tint := Color("#315b3d") if d.owner == "player" else (Color("#693b35") if d.owner == "enemy" else Color("#5c5c50"))
		if p.id == selected_id:
			tint = Color("#9a7937")
		b.text = "%s\n%s\nقوات: %d\nمبانٍ: %d/8" % [d.name,owner_text,d.units.size(),d.buildings.size()]
		b.add_theme_stylebox_override("normal",_style(tint))
		b.add_theme_stylebox_override("hover",_style(tint.lightened(0.15)))
		b.add_theme_color_override("font_color",TEXT)
	_render_details()

func _render_details() -> void:
	for c in detail_box.get_children():
		c.queue_free()
	var d: Dictionary = provinces[selected_id]
	_add_label("%s — %s" % [d.name,"ملكك" if d.owner=="player" else ("العدو" if d.owner=="enemy" else "محايدة")],GOLD,20)
	_add_label("القوات: %d | الصحة الإجمالية: %.0f | الضرر: %d" % [d.units.size(),_total_health(d.units),_total_damage(d.units)])
	_add_label("المنشآت (%d/8):" % d.buildings.size())
	for building in d.buildings:
		_add_label("• %s — مستوى %d" % [building.name,building.level])
	if d.owner != "player":
		_add_button("مهاجمة المحافظة",_attack_selected,d.units.size()==0 and d.owner=="neutral")
		return
	_add_label("إنشاء منشأة:")
	for name in BUILDINGS:
		var def: Dictionary = BUILDINGS[name]
		var disabled := d.buildings.size() >= 8 or resources.gold < int(def.cost)
		if name == "مستشفى" and _has_building(d,"hospital"):
			disabled = true
		_add_button("%s — %d ذهب" % [name,def.cost],_build.bind(name),disabled)
	_add_label("تجنيد:")
	var camp_level := _building_level(d,"soldier_camp")
	if camp_level > 0:
		var unit_cost := [1000,1500,2500][camp_level-1]
		_add_button("تجنيد جندي مستوى %d — %d ذهب" % [camp_level,unit_cost],_recruit,resources.gold<unit_cost)
	else:
		_add_label("ابنِ معسكر جنود لفتح التجنيد.")
	_add_label("تطوير المنشآت:")
	for i in range(d.buildings.size()):
		var building: Dictionary = d.buildings[i]
		if building.level >= int(BUILDINGS[building.name].max):
			continue
		var costs: Array = UPGRADE_COSTS[building.id]
		var cost := int(costs[building.level])
		if building.id == "gold_mine":
			_add_button("تطوير منجم الذهب (السعر غير محدد)",_upgrade.bind(i),true)
		else:
			_add_button("تطوير %s إلى %d — %d ذهب" % [building.name,building.level+1,cost],_upgrade.bind(i),resources.gold<cost or cost<=0)
	if move_origin == selected_id:
		_add_label("اختر محافظة صديقة مجاورة لنقل القوات إليها.",GOLD)
	elif move_origin != "":
		_add_button("نقل القوات من %s إلى هنا" % provinces[move_origin].name,_move_troops,not _can_move(move_origin,selected_id))
	else:
		if d.units.size()>0:
			_add_button("اختيارها كمصدر لنقل القوات",_set_move_origin)

func _add_label(t: String, color: Color=MUTED, size: int=15) -> void:
	var l := Label.new()
	l.text=t
	l.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
	l.add_theme_color_override("font_color",color)
	l.add_theme_font_size_override("font_size",size)
	detail_box.add_child(l)

func _add_button(t: String, callback: Callable, disabled: bool=false) -> void:
	var b := Button.new()
	b.text=t
	b.disabled=disabled
	b.custom_minimum_size.y=34
	b.pressed.connect(callback)
	detail_box.add_child(b)

func _on_province_pressed(id: String) -> void:
	selected_id=id
	_refresh()

func _build(name: String) -> void:
	var d: Dictionary=provinces[selected_id]
	var def: Dictionary=BUILDINGS[name]
	if d.owner!="player" or d.buildings.size()>=8 or resources.gold<int(def.cost):
		return
	if name=="مستشفى" and _has_building(d,"hospital"):
		return
	resources.gold-=int(def.cost)
	d.buildings.append({"id":def.id,"name":name,"level":1,"heal_clock":0.0})
	_set_status("تم إنشاء %s في %s." % [name,d.name])
	_refresh()

func _upgrade(index: int) -> void:
	var d: Dictionary=provinces[selected_id]
	if index<0 or index>=d.buildings.size(): return
	var building: Dictionary=d.buildings[index]
	var costs: Array=UPGRADE_COSTS[building.id]
	var cost:=int(costs[building.level])
	if cost<=0 or resources.gold<cost or building.level>=3: return
	resources.gold-=cost
	building.level+=1
	_set_status("تم تطوير %s إلى المستوى %d." % [building.name,building.level])
	_refresh()

func _recruit() -> void:
	var d: Dictionary=provinces[selected_id]
	var level:=_building_level(d,"soldier_camp")
	if level==0: return
	var costs: Array=[1000,1500,2500]
	var cost:=costs[level-1]
	if resources.gold<cost: return
	resources.gold-=cost
	d.units.append(_new_unit(level,"player"))
	_set_status("تم تدريب جندي مستوى %d في %s." % [level,d.name])
	_refresh()

func _attack_selected() -> void:
	var target: Dictionary=provinces[selected_id]
	if target.owner=="player" or target.battle:
		_set_status("لا يمكن مهاجمة محافظة تملكها أو تدور فيها معركة بالفعل.")
		return
	var source_id: String=""
	for p in PROVINCES:
		var candidate: Dictionary=provinces[p.id]
		if candidate.owner=="player" and not candidate.units.is_empty() and selected_id in candidate.neighbors:
			source_id=p.id
			break
	if source_id=="":
		_set_status("لا توجد قوات في محافظة صديقة مجاورة للهجوم.")
		return
	var attackers: Array=provinces[source_id].units
	var attacking_units: Array=[]
	for unit in attackers:
		if unit.owner=="player": attacking_units.append(unit)
	if attacking_units.is_empty(): return
	target.units.append_array(attacking_units.duplicate(true))
	provinces[source_id].units.clear()
	target.battle=true
	_set_status("بدأت المعركة في %s. تتبادل القوات الضرر تلقائياً كل ثانية." % target.name)
	_refresh()

func _set_move_origin() -> void:
	move_origin=selected_id
	_refresh()

func _can_move(from_id: String,to_id: String) -> bool:
	if from_id=="" or from_id==to_id: return false
	var a: Dictionary=provinces[from_id]
	var b: Dictionary=provinces[to_id]
	return a.owner=="player" and b.owner=="player" and to_id in a.neighbors and not a.units.is_empty()

func _move_troops() -> void:
	if not _can_move(move_origin,selected_id): return
	provinces[selected_id].units.append_array(provinces[move_origin].units)
	provinces[move_origin].units=[]
	_set_status("تم نقل القوات إلى %s." % provinces[selected_id].name)
	move_origin=""
	_refresh()

func _produce_resources() -> void:
	for id in provinces:
		var d: Dictionary=provinces[id]
		if d.owner!="player": continue
		for building in d.buildings:
			var level: int=building.level
			if building.id=="gold_mine":
				var amounts: Array=[150,150,170]
				var intervals: Array=[5,3,1]
				if int(Time.get_ticks_msec()/1000)%intervals[level-1]==0: resources.gold+=amounts[level-1]
			elif building.id=="iron_factory":
				var amounts: Array=[180,200,250]
				var intervals: Array=[5,3,2]
				if int(Time.get_ticks_msec()/1000)%intervals[level-1]==0: resources.iron+=amounts[level-1]
			elif building.id=="oil_field":
				var amounts: Array=[300,3000,400]
				var intervals: Array=[5,4,2]
				if int(Time.get_ticks_msec()/1000)%intervals[level-1]==0: resources.oil+=amounts[level-1]

func _heal_hospitals() -> void:
	for id in provinces:
		var d: Dictionary=provinces[id]
		if d.owner!="player": continue
		for building in d.buildings:
			if building.id!="hospital": continue
			building.heal_clock+=1.0
			if building.heal_clock>=30.0:
				building.heal_clock=0.0
				var percent: Array=[0.10,0.12,0.15]
				var damaged: Array=[]
				for unit in d.units:
					if unit.health<unit.max_health: damaged.append(unit)
				if not damaged.is_empty():
					var each:=unit_max_heal(damaged,percent[building.level-1])/damaged.size()
					for unit in damaged: unit.health=minf(unit.max_health,unit.health+each)

func unit_max_heal(units: Array, rate: float) -> float:
	var total:=0.0
	for unit in units: total+=unit.max_health*rate
	return total

func _resolve_battles() -> void:
	var changed := false
	for id in provinces:
		var d: Dictionary=provinces[id]
		if not d.battle: continue
		var player_units: Array=[]
		var enemy_units: Array=[]
		for unit in d.units:
			if unit.owner=="player": player_units.append(unit)
			else: enemy_units.append(unit)
		if player_units.is_empty() or enemy_units.is_empty():
			d.battle=false
			if player_units.is_empty():
				d.owner="enemy"
				d.units=enemy_units
				_set_status("خسرت قواتك معركة %s." % d.name)
			else:
				d.owner="player"
				d.units=player_units
				_set_status("انتصرت قواتك واحتلت %s!" % d.name)
			changed=true
			continue
		var player_damage:=0
		var enemy_damage:=0
		for unit in player_units: player_damage+=int(unit.damage)
		for unit in enemy_units: enemy_damage+=int(unit.damage)
		_apply_damage(enemy_units,player_damage)
		_apply_damage(player_units,enemy_damage)
		d.units=player_units+enemy_units
		changed=true
	if changed: _refresh()
	_check_victory()

func _apply_damage(units: Array, damage: int) -> void:
	var remaining:=damage
	for unit in units:
		if remaining<=0: break
		var dealt:=minf(float(remaining),unit.health)
		unit.health-=dealt
		remaining-=int(dealt)
	for i in range(units.size()-1,-1,-1):
		if units[i].health<=0: units.remove_at(i)

func _check_victory() -> void:
	var enemy_count:=0
	var player_count:=0
	for id in provinces:
		if provinces[id].owner=="enemy": enemy_count+=1
		elif provinces[id].owner=="player": player_count+=1
	if enemy_count==0:
		game_over=true
		_set_status("انتصرت! سيطرت على جميع محافظات الخصم.")
	elif player_count==0:
		game_over=true
		_set_status("انتهت المباراة: لم تعد تملك أي محافظة.")

func _has_building(d: Dictionary,id: String) -> bool:
	for b in d.buildings:
		if b.id==id: return true
	return false

func _building_level(d: Dictionary,id: String) -> int:
	for b in d.buildings:
		if b.id==id: return b.level
	return 0

func _total_health(units: Array) -> float:
	var total:=0.0
	for u in units: total+=u.health
	return total

func _total_damage(units: Array) -> int:
	var total:=0
	for u in units: total+=int(u.damage)
	return total

func _set_status(message: String) -> void:
	status_label.text=message
