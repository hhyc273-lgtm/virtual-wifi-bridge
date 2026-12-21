extends Control

const BG := Color("#101b16")
const PANEL := Color("#1c2b23")
const GOLD := Color("#d6ad55")
const TEXT := Color("#f2f0e8")
const MUTED := Color("#a9b5a8")

func _ready() -> void:
	_build_shell()

func _build_shell() -> void:
	var background := ColorRect.new()
	background.color = BG
	background.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(background)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(center)

	var panel := PanelContainer.new()
	panel.custom_minimum_size = Vector2(760, 420)
	center.add_child(panel)
	panel.add_theme_stylebox_override("panel", _panel_style())

	var column := VBoxContainer.new()
	column.alignment = BoxContainer.ALIGNMENT_CENTER
	column.add_theme_constant_override("separation", 18)
	panel.add_child(column)

	var title := Label.new()
	title.text = "GENERALS ARABIA"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 42)
	title.add_theme_color_override("font_color", GOLD)
	column.add_child(title)

	var subtitle := Label.new()
	subtitle.text = "لعبة استراتيجية حربية — سوريا والعراق"
	subtitle.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	subtitle.add_theme_font_size_override("font_size", 24)
	subtitle.add_theme_color_override("font_color", TEXT)
	column.add_child(subtitle)

	var divider := HSeparator.new()
	column.add_child(divider)

	var status := Label.new()
	status.text = "تم إنشاء مشروع Godot الأساسي. يجري الآن بناء أنظمة الخريطة والاقتصاد والوحدات."
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	status.add_theme_font_size_override("font_size", 18)
	status.add_theme_color_override("font_color", MUTED)
	column.add_child(status)

	var note := Label.new()
	note.text = "مرحلة تأسيس المشروع — ليست نسخة لعب مكتملة بعد"
	note.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	note.add_theme_font_size_override("font_size", 15)
	note.add_theme_color_override("font_color", GOLD)
	column.add_child(note)

func _panel_style() -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = PANEL
	style.border_color = Color("#52664e")
	style.set_border_width_all(1)
	style.set_corner_radius_all(16)
	style.content_margin_left = 36
	style.content_margin_right = 36
	style.content_margin_top = 36
	style.content_margin_bottom = 36
	return style
