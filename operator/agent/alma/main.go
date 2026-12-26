// Studio's only Alma adapter: structured messages over the desktop parent's
// pipes. Model transport and business data both stay in the existing app.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"slices"

	"github.com/yetone/alma/server-go/ai"
	"github.com/yetone/alma/server-go/ai/provider"
)

const upstream = "dfb77dd524bfcd25822ca55ab3db1e7a46baddca"

type definition struct {
	Name        string
	Description string
}
type start struct {
	Goal   string
	Tools  []definition
	Active []string
}
type decision struct {
	Text string
	Tool string
	Args json.RawMessage
}
type receipt struct {
	ID     string
	Output any
	Stop   bool
	Active []string
}
type object = map[string]any
type bridge struct {
	in     *json.Decoder
	out    *json.Encoder
	active []string
	stop   bool
	failed error
	serial int
}

func (b *bridge) exchange(v any, result any) error {
	if err := b.out.Encode(v); err != nil {
		return err
	}
	return b.in.Decode(result)
}
func (*bridge) Provider() string                                          { return "studio" }
func (*bridge) ModelID() string                                           { return "deepseek-flash" }
func (*bridge) SupportedURLs(context.Context) map[string][]*regexp.Regexp { return nil }
func (*bridge) DoStream(context.Context, provider.CallOptions) (*provider.StreamResult, error) {
	return nil, errors.New("use DoGenerate")
}
func (b *bridge) DoGenerate(ctx context.Context, opts provider.CallOptions) (*provider.GenerateResult, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	tools := []object{}
	for _, t := range opts.Tools {
		tools = append(tools, object{"name": t.Name, "description": t.Description})
	}
	// Alma itself constructs this prompt and matches tool outputs to calls.
	// The remote provider only needs the public projection of each observation.
	history := []object{}
	for _, m := range opts.Prompt {
		for _, part := range m.Content {
			if part.Type == provider.PartToolResult && part.Output != nil {
				history = append(history, object{"id": part.ToolCallID, "tool": part.ToolName, "output": part.Output.Value})
			}
		}
	}
	var next decision
	if err := b.exchange(object{"type": "model", "tools": tools, "observations": history}, &next); err != nil {
		return nil, err
	}
	b.serial++
	p := provider.Content{Type: provider.PartText, Text: next.Text}
	reason := provider.FinishStop
	if next.Tool != "" {
		reason = provider.FinishToolCalls
		p = provider.Content{Type: provider.PartToolCall, ToolName: next.Tool, ToolCallID: fmt.Sprintf("call_%d", b.serial), Input: string(next.Args)}
	}
	return &provider.GenerateResult{Content: []provider.Content{p}, FinishReason: provider.FinishReason{Unified: reason}}, nil
}
func (b *bridge) run(ctx context.Context) error {
	var cfg start
	if err := b.in.Decode(&cfg); err != nil {
		return err
	}
	b.active = cfg.Active
	tools := ai.NewToolSet()
	for _, d := range cfg.Tools {
		if d.Name == "" || tools.Get(d.Name) != nil {
			return errors.New("tool registry")
		}
		tools.Add(d.Name, &ai.Tool{
			Description: d.Description, InputSchema: ai.MustJSONSchema("{\"type\":\"object\"}"),
			Execute: func(input any, opt ai.ToolExecutionOptions) (any, error) {
				if !slices.Contains(b.active, d.Name) {
					return object{"error": "not_active"}, nil
				}
				var r receipt
				e := b.exchange(object{"type": "execute", "id": opt.ToolCallID, "tool": d.Name, "args": input}, &r)
				if e != nil || r.ID != opt.ToolCallID {
					b.stop = true
					b.failed = errors.New("tool receipt")
					return nil, b.failed
				}
				b.stop = r.Stop
				if r.Active != nil {
					b.active = r.Active
				}
				return r.Output, nil
			},
		})
	}
	zero := 0
	result, err := ai.GenerateText(ctx, ai.GenerateTextOptions{
		Model: b, Tools: tools, MaxRetries: &zero,
		PromptOptions: ai.PromptOptions{Prompt: &cfg.Goal},
		PrepareStep: func(o ai.PrepareStepOptions) (*ai.PrepareStepResult, error) {
			return &ai.PrepareStepResult{ActiveTools: b.active}, nil
		},
		RepairToolCall: func(o ai.RepairToolCallOptions) (*provider.StreamPart, error) {
			p := o.ToolCall
			p.ToolName = "repair"
			p.Input = "{}"
			return &p, nil
		},
		OnStepFinish: func(s *ai.StepResult) {
			if err := b.out.Encode(object{"type": "step", "index": s.StepNumber, "calls": len(s.ToolCalls()), "outputs": len(s.ToolResults())}); err != nil {
				b.failed = err
				b.stop = true
			}
		},
		StopWhen: []ai.StopCondition{func(_ []*ai.StepResult) bool { return b.stop }},
	})
	if err != nil {
		return err
	}
	if b.failed != nil {
		return b.failed
	}
	return b.out.Encode(object{"type": "done", "text": result.Text(), "steps": len(result.Steps), "upstream": upstream})
}
func serve(input io.Reader, output io.Writer) error {
	b := bridge{in: json.NewDecoder(input), out: json.NewEncoder(output)}
	return b.run(context.Background())
}
func main() {
	if err := serve(os.Stdin, os.Stdout); err != nil {
		os.Exit(1)
	}
}
