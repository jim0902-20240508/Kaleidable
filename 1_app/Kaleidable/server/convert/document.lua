local IS_HTML = FORMAT:match('html') ~= nil
local IS_DOCX = FORMAT == 'docx'
local IS_LATEX = FORMAT == 'latex'

local COLOR_NAMES = { 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'brown', 'black', 'white' }
local MAX_HEADING = 6
local CONTAINERS = { table = true, ul = true, ol = true, dl = true, pre = true, figure = true, blockquote = true }
local VISUAL_STYLES = { 'font%-size', 'font%-family', 'text%-align', 'border', 'padding', 'margin', 'width', 'height' }
local INLINE_TAGS = {
  b = pandoc.Strong,
  strong = pandoc.Strong,
  i = pandoc.Emph,
  em = pandoc.Emph,
  u = pandoc.Underline,
  s = pandoc.Strikeout,
  del = pandoc.Strikeout,
  sup = pandoc.Superscript,
  sub = pandoc.Subscript,
}
local RUN_STYLES = {
  Strong = 'bold',
  Emph = 'italic',
  Strikeout = 'strike',
  Underline = 'underline',
  Superscript = 'superscript',
  Subscript = 'subscript',
  SmallCaps = 'smallcaps',
}

local options = nil
local warned = {}
local render
local color_filter

local function warn_once(message)
  if warned[message] then return end
  warned[message] = true
  io.stderr:write('[WARNING] ' .. message .. '\n')
end

local function extend(context, changes)
  local result = {}
  for key, value in pairs(context) do result[key] = value end
  for key, value in pairs(changes) do result[key] = value end
  return result
end

local function read_color(element, kind)
  local value = element.attributes['data-' .. kind] or element.attributes[kind]
  if not value then return nil end
  local hex = value:match('^#(%x%x%x%x%x%x)$')
  if hex then return { hex = hex } end
  local found = options[kind][value]
  return found and { name = value, hex = found } or nil
end

local function has_color(inlines)
  local found = false
  inlines:walk({
    Span = function(element)
      if read_color(element, 'fg') or read_color(element, 'bg') then found = true end
    end,
  })
  return found
end

local function default_text(background)
  return background.name == 'white' and options.fg.black or options.text
end

local function raw_html(text)
  return pandoc.RawInline('html', text)
end

local function raw_latex(text)
  return pandoc.RawInline('latex', text)
end

local function escape_xml(text)
  return (text:gsub('[&<>]', { ['&'] = '&amp;', ['<'] = '&lt;', ['>'] = '&gt;' }))
end

local function docx_run(content, context)
  local properties = {}
  local function add(condition, xml)
    if condition then table.insert(properties, xml) end
  end
  add(context.code, '<w:rStyle w:val="VerbatimChar"/>')
  add(context.bold, '<w:b/><w:bCs/>')
  add(context.italic, '<w:i/><w:iCs/>')
  add(context.smallcaps, '<w:smallCaps/>')
  add(context.strike, '<w:strike/>')
  add(context.fg, '<w:color w:val="' .. (context.fg or ''):upper() .. '"/>')
  add(context.underline, '<w:u w:val="single"/>')
  add(context.bg, '<w:shd w:val="clear" w:color="auto" w:fill="' .. (context.bg or ''):upper() .. '"/>')
  add(context.superscript, '<w:vertAlign w:val="superscript"/>')
  add(context.subscript and not context.superscript, '<w:vertAlign w:val="subscript"/>')
  return pandoc.RawInline('openxml', '<w:r><w:rPr>' .. table.concat(properties) .. '</w:rPr>' .. content .. '</w:r>')
end

local function docx_text(text, context)
  return docx_run('<w:t xml:space="preserve">' .. escape_xml(text) .. '</w:t>', context)
end

local function render_docx(element, context)
  local tag = element.tag
  if tag == 'Str' then return { docx_text(element.text, context) } end
  if tag == 'Space' or tag == 'SoftBreak' then return { docx_text(' ', context) } end
  if tag == 'LineBreak' then return { docx_run('<w:br/>', context) } end
  if tag == 'Code' then return { docx_text(element.text, extend(context, { code = true })) } end
  return nil
end

local function is_wide(code)
  return code >= 0x2E80 and code <= 0x9FFF or code >= 0xAC00 and code <= 0xD7AF or code >= 0xF900 and code <= 0xFAFF
    or code >= 0xFF00 and code <= 0xFFEF or code >= 0x20000
end

local function latex_box(content, background)
  return { raw_latex('\\KaleidableBackground{' .. background:upper() .. '}{'), content, raw_latex('}') }
end

local function split_words(text)
  local words = {}
  local word = ''
  for _, code in utf8.codes(text) do
    local character = utf8.char(code)
    if is_wide(code) then
      if word ~= '' then table.insert(words, word) end
      table.insert(words, character)
      word = ''
    else
      word = word .. character
    end
  end
  if word ~= '' then table.insert(words, word) end
  return words
end

local function render_latex(element, context)
  if not context.bg then return nil end
  local tag = element.tag
  if tag == 'Str' then
    local result = {}
    for _, word in ipairs(split_words(element.text)) do
      for _, item in ipairs(latex_box(pandoc.Str(word), context.bg)) do table.insert(result, item) end
    end
    return result
  end
  if tag == 'Space' or tag == 'SoftBreak' then return latex_box(raw_latex('\\ '), context.bg) end
  if tag == 'Code' or tag == 'Math' and element.mathtype == 'InlineMath' then return latex_box(element, context.bg) end
  return nil
end

local function wrap(before, content, after)
  local result = pandoc.Inlines({ before })
  result:extend(content)
  result:insert(after)
  return result
end

local function html_foreground(content, foreground)
  if options.mode == 'class' and foreground.name then
    return wrap(raw_html('<span class="fg-' .. foreground.name .. '">'), content, raw_html('</span>'))
  end
  return wrap(raw_html('<span style="color:#' .. foreground.hex .. '">'), content, raw_html('</span>'))
end

local function html_background(content, background, has_foreground)
  local text = default_text(background)
  if options.mode ~= 'class' then
    local color = has_foreground and 'inherit' or '#' .. text
    return wrap(raw_html('<mark style="background-color:#' .. background.hex .. ';color:' .. color .. '">'), content, raw_html('</mark>'))
  end
  local classes = {}
  if background.name and background.name ~= 'default' then table.insert(classes, 'bg-' .. background.name) end
  if not has_foreground then table.insert(classes, background.name == 'white' and 'bg-text-black' or 'bg-text') end
  local attributes = #classes > 0 and ' class="' .. table.concat(classes, ' ') .. '"' or ''
  if not background.name then attributes = attributes .. ' style="background-color:#' .. background.hex .. '"' end
  return wrap(raw_html('<mark' .. attributes .. '>'), content, raw_html('</mark>'))
end

local function render_colors(element, context)
  local foreground = read_color(element, 'fg')
  local background = read_color(element, 'bg')
  local changes = {}
  if background then
    changes.bg = background.hex
    if not context.explicit and not foreground then changes.fg = default_text(background) end
  end
  if foreground then
    changes.fg = foreground.hex
    changes.explicit = true
  end
  local inner = extend(context, changes)
  local content = render(element.content, inner)

  if IS_HTML then
    if foreground then content = html_foreground(content, foreground) end
    if background then content = html_background(content, background, context.explicit or foreground ~= nil) end
  elseif IS_LATEX and changes.fg then
    content = wrap(raw_latex('\\textcolor[HTML]{' .. changes.fg:upper() .. '}{'), content, raw_latex('}'))
  end

  local attributes = {}
  for key, value in pairs(element.attributes) do
    local name = key:gsub('^data%-', '')
    if name ~= 'fg' and name ~= 'bg' then attributes[key] = value end
  end
  if IS_HTML and (element.identifier ~= '' or #element.classes > 0 or next(attributes)) then
    return { pandoc.Span(content, pandoc.Attr(element.identifier, element.classes, attributes)) }
  end
  return content
end

local function render_element(element, context)
  local tag = element.tag
  if tag == 'Span' then
    if read_color(element, 'fg') or read_color(element, 'bg') then return render_colors(element, context) end
    element.content = render(element.content, context)
    return { element }
  end
  local style = RUN_STYLES[tag]
  if style then
    local content = render(element.content, extend(context, { [style] = true }))
    if IS_DOCX and (context.fg or context.bg) then return content end
    element.content = content
    return { element }
  end
  if tag == 'Link' or tag == 'Quoted' then
    element.content = render(element.content, context)
    return { element }
  end
  if tag == 'Note' then
    element.content = element.content:walk(color_filter)
    return { element }
  end
  if IS_DOCX and (context.fg or context.bg) then return render_docx(element, context) or { element } end
  if IS_LATEX then return render_latex(element, context) or { element } end
  return { element }
end

render = function(inlines, context)
  local result = pandoc.Inlines({})
  for _, element in ipairs(inlines) do
    for _, item in ipairs(render_element(element, context)) do result:insert(item) end
  end
  return result
end

color_filter = {
  traverse = 'topdown',
  Inlines = function(inlines)
    if not has_color(inlines) then return nil end
    return render(inlines, {}), false
  end,
}

local function is_raw_html(element, tag)
  return element.tag == tag and element.format:match('html') ~= nil
end

local function read_html(text)
  return pandoc.read(text, 'html').blocks
end

local function tag_depth(text, name)
  local depth = 0
  for slash, found in text:lower():gmatch('<(/?)([%a][%w]*)') do
    if found == name then depth = depth + (slash == '/' and -1 or 1) end
  end
  return depth
end

local function container_end(blocks, start, name)
  local depth = 0
  for index = start, #blocks do
    if is_raw_html(blocks[index], 'RawBlock') then
      depth = depth + tag_depth(blocks[index].text, name)
      if depth <= 0 then return index end
    end
  end
  return nil
end

local function convert_raw_blocks(blocks)
  local result = pandoc.Blocks({})
  local index = 1
  while index <= #blocks do
    local block = blocks[index]
    if not is_raw_html(block, 'RawBlock') then
      result:insert(block)
    else
      local name = (block.text:match('^%s*<([%a][%w]*)') or ''):lower()
      local last = CONTAINERS[name] and container_end(blocks, index, name)
      if last then
        local segment = pandoc.Blocks({})
        for position = index, last do segment:insert(blocks[position]) end
        result:extend(read_html(pandoc.write(pandoc.Pandoc(segment), 'html')))
        index = last
      elseif name == 'hr' then
        result:insert(pandoc.HorizontalRule())
      else
        result:extend(read_html(block.text))
      end
    end
    index = index + 1
  end
  return result
end

local function convert_raw_inlines(inlines)
  local levels = { { content = pandoc.Inlines({}) } }
  local function close_level()
    local level = table.remove(levels)
    local parent = levels[#levels].content
    parent:insert(level.raw)
    parent:extend(level.content)
  end
  for _, element in ipairs(inlines) do
    local slash, name
    if is_raw_html(element, 'RawInline') then
      slash, name = element.text:match('^<(/?)([%a][%w]*)')
      name = name and name:lower()
    end
    if name == 'br' then
      levels[#levels].content:insert(pandoc.LineBreak())
    elseif name and INLINE_TAGS[name] and slash == '' then
      table.insert(levels, { name = name, raw = element, content = pandoc.Inlines({}) })
    elseif name and INLINE_TAGS[name] then
      local matched = false
      for _, level in ipairs(levels) do matched = matched or level.name == name end
      if matched then
        while levels[#levels].name ~= name do close_level() end
        local level = table.remove(levels)
        levels[#levels].content:insert(INLINE_TAGS[name](level.content))
      else
        levels[#levels].content:insert(element)
      end
    else
      levels[#levels].content:insert(element)
    end
  end
  while #levels > 1 do close_level() end
  return levels[1].content
end

local function warn_style(element)
  local style = element.attributes.style
  if not style then return end
  for _, name in ipairs(VISUAL_STYLES) do
    if style:match(name) then warn_once('Style not supported in ' .. FORMAT .. ': ' .. name:gsub('%%', '')) end
  end
end

local raw_filter = {
  Blocks = convert_raw_blocks,
  Inlines = convert_raw_inlines,
}

local output_filter = {
  Header = function(element)
    if element.level > MAX_HEADING then return pandoc.Para({ pandoc.Strong(element.content) }) end
  end,
  Image = function(element)
    if not element.src:match('^%a[%w+.-]*://') and not element.src:match('^[/\\][/\\]') then return nil end
    local caption = #element.caption > 0 and element.caption or pandoc.Inlines({ pandoc.Str(element.src) })
    return pandoc.Link(caption, element.src, element.title)
  end,
  Span = warn_style,
  Div = warn_style,
}

local function html_styles()
  local rules = {
    'mark { background-color: #' .. options.bg.default .. '; color: inherit; }',
    '.bg-text { color: #' .. options.text .. '; }',
    '.bg-text-black { color: #' .. options.fg.black .. '; }',
  }
  for _, name in ipairs(COLOR_NAMES) do
    table.insert(rules, '.fg-' .. name .. ' { color: #' .. options.fg[name] .. '; }')
    table.insert(rules, '.bg-' .. name .. ' { background-color: #' .. options.bg[name] .. '; }')
  end
  return pandoc.RawBlock('html', '<style>\n' .. table.concat(rules, '\n') .. '\n</style>')
end

local function latex_setup()
  return pandoc.RawBlock('latex', table.concat({
    '\\usepackage{xcolor}',
    '\\DeclareRobustCommand{\\KaleidableBackground}[2]{{\\setlength{\\fboxsep}{0pt}\\colorbox[HTML]{#1}{\\strut #2}}\\allowbreak{}}',
  }, '\n'))
end

local function add_header(meta, block)
  local current = meta['header-includes']
  local includes = pandoc.List({})
  if pandoc.utils.type(current) == 'List' then
    includes:extend(current)
  elseif current then
    includes:insert(current)
  end
  includes:insert(pandoc.MetaBlocks({ block }))
  meta['header-includes'] = includes
end

function Pandoc(document)
  options = pandoc.json.decode(pandoc.utils.stringify(document.meta.kaleidable), false)
  document.meta.kaleidable = nil
  if not IS_HTML then document = document:walk(raw_filter):walk(output_filter) end
  document = document:walk(color_filter)
  if IS_HTML and options.mode == 'class' then add_header(document.meta, html_styles()) end
  if IS_LATEX then add_header(document.meta, latex_setup()) end
  return document
end
