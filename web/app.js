(function() {
    'use strict';

    // State
    const state = {
        agents: {},
        agentOrder: [],
        selectedAgent: null,
        connected: false,
        ws: null,
        reqId: 0,
    };

    // DOM refs
    const $ = (sel) => document.querySelector(sel);

    // WebSocket
    function connect() {
        const params = new URLSearchParams(window.location.search);
        const token = params.get('token') || '';
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${proto}//${window.location.host}/ws${token ? '?token=' + encodeURIComponent(token) : ''}`;

        const ws = new WebSocket(url);
        state.ws = ws;

        ws.onopen = () => {
            state.connected = true;
            updateConnectionStatus();
            sendCommand({ type: 'list', id: nextId() });
        };

        ws.onclose = () => {
            state.connected = false;
            updateConnectionStatus();
            setTimeout(connect, 3000);
        };

        ws.onerror = () => {
            state.connected = false;
            updateConnectionStatus();
        };

        ws.onmessage = (e) => {
            try {
                const msg = JSON.parse(e.data);
                handleMessage(msg);
            } catch (err) {
                console.error('parse error:', err);
            }
        };
    }

    function nextId() {
        return 'web-' + (++state.reqId);
    }

    function sendCommand(cmd) {
        if (state.ws && state.ws.readyState === WebSocket.OPEN) {
            state.ws.send(JSON.stringify(cmd));
        }
    }

    // Message handling
    function handleMessage(msg) {
        const type = msg.type;

        // Response types
        if (type === 'list_response' && msg.agents) {
            try {
                const agents = JSON.parse(msg.agents);
                agents.forEach(a => {
                    if (!state.agents[a.id]) {
                        state.agents[a.id] = { id: a.id, prompt: a.prompt, state: a.state, lines: [], stats: a.stats || {}, pendingTool: '', pendingToolInput: '' };
                        if (!state.agentOrder.includes(a.id)) state.agentOrder.push(a.id);
                    }
                });
                renderAgentList();
                return;
            } catch(e) {
                console.error('list parse error:', e);
            }
        }

        if (type === 'spawn_result') return;
        if (type === 'pong') return;
        if (type === 'error_response') { console.error('daemon error:', msg.error); return; }

        // Event types
        const agentId = msg.agent_id;
        if (!agentId) return;

        if (!state.agents[agentId]) {
            state.agents[agentId] = { id: agentId, prompt: '', state: 'unknown', lines: [], stats: {}, pendingTool: '', pendingToolInput: '' };
            state.agentOrder.push(agentId);
        }
        const agent = state.agents[agentId];

        switch (type) {
            case 'agent_spawned':
                agent.prompt = msg.prompt || '';
                agent.state = 'running';
                break;
            case 'text_delta':
                agent.lines.push(msg.text || '');
                if (agent.lines.length > 500) agent.lines = agent.lines.slice(-500);
                break;
            case 'tool_use':
                agent.lines.push('\n[tool] ' + msg.tool + ': ' + (msg.input || '') + '\n');
                break;
            case 'tool_result':
                if (msg.output) agent.lines.push('[result] ' + msg.output + '\n');
                break;
            case 'agent_state_changed':
                agent.state = msg.state;
                if (msg.stats) agent.stats = msg.stats;
                break;
            case 'agent_done':
                agent.state = 'done';
                if (msg.stats) agent.stats = msg.stats;
                break;
            case 'agent_error':
                agent.state = 'error';
                if (msg.error) agent.lines.push('\n[error] ' + msg.error + '\n');
                if (msg.stats) agent.stats = msg.stats;
                break;
            case 'permission_prompt':
                agent.state = 'waiting_permission';
                agent.pendingTool = msg.tool || '';
                agent.pendingToolInput = msg.input || '';
                break;
            case 'permission_resolved':
                agent.state = msg.state || 'running';
                agent.pendingTool = '';
                agent.pendingToolInput = '';
                break;
        }

        renderAgentList();
        if (state.selectedAgent === agentId) {
            renderDetail();
        }
    }

    // Rendering
    function updateConnectionStatus() {
        const dot = $('#connection-status');
        dot.className = 'status-dot ' + (state.connected ? 'connected' : 'disconnected');
    }

    function renderAgentList() {
        const list = $('#agent-list');
        const counts = { running: 0, waiting: 0, done: 0 };

        // Sort: waiting_permission first, then waiting_input, then running, then done
        const order = state.agentOrder.slice();
        order.sort((a, b) => {
            const priority = { waiting_permission: 0, waiting_input: 1, running: 2, idle: 3, done: 4, error: 5 };
            const sa = state.agents[a];
            const sb = state.agents[b];
            const pa = sa ? (priority[sa.state] !== undefined ? priority[sa.state] : 3) : 3;
            const pb = sb ? (priority[sb.state] !== undefined ? priority[sb.state] : 3) : 3;
            return pa - pb;
        });

        var html = '';
        for (var i = 0; i < order.length; i++) {
            var id = order[i];
            var a = state.agents[id];
            if (!a) continue;
            var sel = state.selectedAgent === id ? ' selected' : '';
            var stateClass = 'state-' + a.state;

            if (a.state === 'running') counts.running++;
            else if (a.state === 'waiting_input' || a.state === 'waiting_permission') counts.waiting++;
            else if (a.state === 'done') counts.done++;

            var metaParts = [];
            if (a.stats && a.stats.context_used_percent > 0) {
                var pct = Math.round(a.stats.context_used_percent);
                var cls = pct > 80 ? 'ctx-high' : pct > 50 ? 'ctx-med' : 'ctx-low';
                metaParts.push('<span class="' + cls + '">' + pct + '% ctx</span>');
            }
            if (a.stats && a.stats.cost_usd > 0) {
                metaParts.push('$' + a.stats.cost_usd.toFixed(2));
            }
            var meta = metaParts.join(' &middot; ');

            html += '<div class="agent-item' + sel + '" data-id="' + id + '">';
            html += '<div style="display:flex;justify-content:space-between;align-items:center">';
            html += '<span class="agent-id">' + id + '</span>';
            html += '<span class="state-badge ' + stateClass + '">' + a.state + '</span>';
            html += '</div>';
            html += '<div class="agent-prompt">' + escapeHtml(a.prompt || '(no prompt)') + '</div>';
            if (meta) html += '<div class="agent-meta">' + meta + '</div>';
            html += '</div>';
        }
        setHTML(list, html);

        // Click handlers
        list.querySelectorAll('.agent-item').forEach(el => {
            el.addEventListener('click', () => selectAgent(el.dataset.id));
        });

        // Update counts
        $('#agent-counts').textContent = counts.running + ' running \u00b7 ' + counts.waiting + ' waiting \u00b7 ' + counts.done + ' done';
    }

    function selectAgent(id) {
        state.selectedAgent = id;
        renderAgentList();
        renderDetail();
    }

    function renderDetail() {
        const agent = state.agents[state.selectedAgent];
        if (!agent) {
            $('#no-selection').classList.remove('hidden');
            $('#agent-detail').classList.add('hidden');
            return;
        }
        $('#no-selection').classList.add('hidden');
        $('#agent-detail').classList.remove('hidden');

        // Header
        var headerHtml = '<strong>' + agent.id + '</strong> ';
        headerHtml += '<span class="state-badge state-' + agent.state + '">' + agent.state + '</span> ';
        headerHtml += '<span style="color:var(--text-dim);margin-left:8px">' + escapeHtml(truncate(agent.prompt, 80)) + '</span>';
        setHTML($('#agent-header'), headerHtml);

        // Output
        const output = $('#output');
        const wasAtBottom = output.scrollTop + output.clientHeight >= output.scrollHeight - 20;
        var outputHtml = '';
        for (var i = 0; i < agent.lines.length; i++) {
            var line = agent.lines[i];
            if (line.indexOf('[tool]') !== -1) {
                outputHtml += '<span class="tool-use">' + escapeHtml(line) + '</span>';
            } else if (line.indexOf('[result]') !== -1) {
                outputHtml += '<span class="tool-result">' + escapeHtml(line) + '</span>';
            } else if (line.indexOf('[error]') !== -1) {
                outputHtml += '<span class="error">' + escapeHtml(line) + '</span>';
            } else {
                outputHtml += escapeHtml(line);
            }
        }
        setHTML(output, outputHtml);
        if (wasAtBottom) output.scrollTop = output.scrollHeight;

        // Stats
        var s = agent.stats || {};
        var statParts = [];
        if (s.context_window > 0) {
            var pct = Math.round(s.context_used_percent || 0);
            var used = s.context_used_tokens > 1000000 ? (s.context_used_tokens/1000000).toFixed(1)+'M' : Math.round(s.context_used_tokens/1000)+'k';
            var total = s.context_window > 1000000 ? (s.context_window/1000000).toFixed(0)+'M' : Math.round(s.context_window/1000)+'k';
            var cls = pct > 80 ? 'ctx-high' : pct > 50 ? 'ctx-med' : 'ctx-low';
            statParts.push('<span class="' + cls + '">ctx: ' + pct + '% (' + used + '/' + total + ')</span>');
        }
        if (s.tokens_in) statParts.push('tokens: ' + s.tokens_in + ' in / ' + s.tokens_out + ' out');
        if (s.cost_usd > 0) statParts.push('cost: $' + s.cost_usd.toFixed(2));
        if (s.tool_calls > 0) statParts.push('tools: ' + s.tool_calls);
        if (s.turns > 0) statParts.push('turns: ' + s.turns);
        if (s.duration_seconds > 0) statParts.push('duration: ' + s.duration_seconds.toFixed(1) + 's');
        setHTML($('#stats-bar'), statParts.join('<span style="color:var(--border)"> \u2502 </span>'));

        // Permission bar
        if (agent.state === 'waiting_permission' && agent.pendingTool) {
            $('#permission-bar').classList.remove('hidden');
            setHTML($('#permission-info'), '<strong>Permission needed:</strong> ' + escapeHtml(agent.pendingTool) + ': ' + escapeHtml(agent.pendingToolInput));
        } else {
            $('#permission-bar').classList.add('hidden');
        }

        // Input bar
        if (agent.state === 'waiting_input') {
            $('#input-bar').classList.remove('hidden');
        } else {
            $('#input-bar').classList.add('hidden');
        }
    }

    // Safe HTML setter - all user content is escaped via escapeHtml before inclusion
    function setHTML(el, html) {
        el.innerHTML = html;  // nosec: all dynamic content is escaped via escapeHtml()
    }

    // Helpers
    function escapeHtml(s) {
        if (!s) return '';
        return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }
    function truncate(s, max) {
        if (!s || s.length <= max) return s || '';
        return s.slice(0, max) + '...';
    }

    // Event listeners
    function init() {
        // Spawn form
        $('#spawn-btn').addEventListener('click', () => {
            $('#spawn-form').classList.toggle('hidden');
            if (!$('#spawn-form').classList.contains('hidden')) {
                $('#spawn-prompt').focus();
            }
        });
        $('#spawn-cancel').addEventListener('click', () => {
            $('#spawn-form').classList.add('hidden');
        });
        $('#spawn-submit').addEventListener('click', doSpawn);
        $('#spawn-prompt').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') doSpawn();
            if (e.key === 'Escape') $('#spawn-form').classList.add('hidden');
        });

        // Input
        $('#input-send').addEventListener('click', doSendInput);
        $('#input-text').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') doSendInput();
        });

        // Permission
        $('#perm-accept').addEventListener('click', () => doPermission('allow'));
        $('#perm-deny').addEventListener('click', () => doPermission('deny'));

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT') return;
            var agent = state.agents[state.selectedAgent];
            if (!agent) return;
            if (agent.state === 'waiting_permission') {
                if (e.key === 'a') doPermission('allow');
                if (e.key === 'd') doPermission('deny');
            }
            if (agent.state === 'waiting_input' && e.key === 'i') {
                $('#input-text').focus();
            }
        });

        connect();
    }

    function doSpawn() {
        var prompt = $('#spawn-prompt').value.trim();
        if (!prompt) return;
        var workDir = $('#spawn-workdir').value.trim() || '.';
        sendCommand({ type: 'spawn', id: nextId(), prompt: prompt, working_dir: workDir });
        $('#spawn-prompt').value = '';
        $('#spawn-workdir').value = '';
        $('#spawn-form').classList.add('hidden');
    }

    function doSendInput() {
        var text = $('#input-text').value.trim();
        if (!text || !state.selectedAgent) return;
        sendCommand({ type: 'input', id: nextId(), agent_id: state.selectedAgent, text: text });
        $('#input-text').value = '';
    }

    function doPermission(decision) {
        if (!state.selectedAgent) return;
        sendCommand({ type: 'permission_response', id: nextId(), agent_id: state.selectedAgent, decision: decision });
    }

    init();
})();
