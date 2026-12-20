// help.ts
export interface CommandHelp {
	name: string
	usage: string[]
	summary: string
	details?: string[]
	flags?: string[]
	examples: string[]
}

export const commands: CommandHelp[] = [
	{
		name: "init",
		usage: ["dotgen init"],
		summary: "Create an example config at ~/.config/dotgen/config.ts (mode 600).",
		examples: ["dotgen init"]
	},
	{
		name: "edit",
		usage: ["dotgen edit"],
		summary: "Open the config in $VISUAL or $EDITOR.",
		examples: ["EDITOR='code -w' dotgen edit"]
	},
	{
		name: "generate",
		usage: ["dotgen <env>", "dotgen <project> <env>", "dotgen all <env>"],
		summary: "Write .env.<env>, env.d.ts and (optionally) env.ts for a project, or for every project.",
		details: ["`dotgen <env>` uses the project whose folder you are in. Files dotgen didn't write are never overwritten without --force."],
		flags: ["--dry-run   show what would be written, write nothing", "--force     overwrite files dotgen didn't generate", "-v          with --dry-run, show values (secrets only by length)"],
		examples: ["cd ~/Projects/myapp && dotgen development", "dotgen myapp production --dry-run", "dotgen all development"]
	},
	{
		name: "check",
		usage: ["dotgen check [project] [--json]"],
		summary: "Validate everything without writing: schema, names, conflicts, paths, stale generated files, missing variables and secrets.",
		details: ["Exits 1 when there are errors (warnings don't count)."],
		flags: ["--json   machine-readable result"],
		examples: ["dotgen check", "dotgen check myapp --json"]
	},
	{
		name: "list",
		usage: ["dotgen list [project] [--json]"],
		summary: "Projects, targets, environments, variables (never values) and ports.",
		flags: ["--json   machine-readable result"],
		examples: ["dotgen list", "dotgen list myapp --json"]
	},
	{
		name: "get",
		usage: ["dotgen get <project> <target> <NAME> [--env <env>] [--reveal] [--json]"],
		summary: "One variable's metadata: type, length, source and a short hash. Never a secret's value.",
		flags: ["--env <env>   environment (default: development)", "--reveal      print the value (non-secrets only)", "--json        machine-readable result"],
		examples: ["dotgen get myapp backend DATABASE_PORT", "dotgen get myapp backend DATABASE_PORT --reveal --env production"]
	},
	{
		name: "set",
		usage: ["dotgen set <project> <target> <NAME> <value> [--env <env>]", "dotgen set --secret <project> <target> <NAME> [--env <env>]"],
		summary: "Set a variable in the config. A secret is typed hidden at the terminal and stored in the vault.",
		details: ["A non-secret value is an argument; a secret never is. Without a terminal, --secret fails and says who should run it."],
		flags: ["--secret    prompt for the value (hidden) and store it in the vault", "--env <env>  environment (default: development)", "--dry-run   show the change, write nothing", "--json      machine-readable result"],
		examples: ["dotgen set myapp backend DATABASE_PORT 1500", "dotgen set --secret myapp backend DATABASE_PASSWORD --env production"]
	},
	{
		name: "run",
		usage: ["dotgen run [--env <env>] [--project <name>] [--target <name>] -- <command> [args…]"],
		summary: "Run a command with the target's variables (secrets included) in its environment. Writes no file.",
		details: ["The target comes from the current folder unless --target says otherwise. Stdio, signals and the exit code are forwarded; a missing command exits 127."],
		flags: ["--env <env>        environment (default: development)", "--project <name>  when you are outside the project folder", "--target <name>   when the project has several targets"],
		examples: ["cd apps/backend && dotgen run -- bun dev", "dotgen run --env production --target frontend -- bunx vite build"]
	},
	{
		name: "vault",
		usage: ["dotgen vault status [--json]", "dotgen vault migrate [--dry-run] [--json]", "dotgen vault access helper|security [--dry-run] [--json]", "dotgen vault log [--since 1d] [--json]"],
		summary: "The local vault: where secrets live, moving plain-text ones in, who can read them, who did.",
		details: [
			"status    which store, Touch ID, how many secrets, which references are missing",
			"migrate   move every plain-text secret from the config into the vault (backup: config.ts.bak)",
			"access    helper: only dotgen's helper reads items without a macOS prompt; security: the default",
			"log       every secret read: time, key, command, folder, parent process (never values)"
		],
		flags: ["--dry-run   show what would move, move nothing", "--since <d>  only reads from the last <d> (e.g. 30m, 1d)", "--json      machine-readable result"],
		examples: ["dotgen vault status", "dotgen vault migrate --dry-run", "dotgen vault access helper", "dotgen vault log --since 1d"]
	},
	{
		name: "skill",
		usage: ["dotgen skill install [--print] [--to <dir>]"],
		summary: "Install the AI-agent skill into ~/.claude/skills/dotgen.",
		flags: ["--print     print the skill instead of installing it", "--to <dir>  install somewhere else"],
		examples: ["dotgen skill install", "dotgen skill install --print"]
	},
	{
		name: "ports",
		usage: ["dotgen ports", "dotgen ports <project> <seed> [<target>=<port> …]"],
		summary: "Show the port table, or set a project's seed or explicit ports. Collisions fail without writing.",
		details: ["Each target's port is the seed plus its offset (backend +1, frontend +2 by default)."],
		flags: ["--dry-run   show the change, write nothing"],
		examples: ["dotgen ports", "dotgen ports myapp 5010", "dotgen ports myapp backend=5015"]
	},
	{
		name: "share",
		usage: ["dotgen share", "dotgen share --only <fields> | --yes [--skip <fields>] [--local <fields>]"],
		summary: "Find values repeated across projects and move the ones you pick into `shared`.",
		details: ["Fields are comma-separated; a prefix covers everything below it. Without a terminal, use --only or --yes."],
		flags: ["--dry-run      show the candidates, write nothing", "--yes, -y       move all of them", "--only <fields>  move just these", "--skip <fields>  with --yes, except these", "--local <fields> never suggest these again", "-v              show values (secrets only by length)"],
		examples: ["dotgen share --dry-run", "dotgen share --yes --skip backend.database.name"]
	},
	{
		name: "import",
		usage: ["dotgen import <file> [env] [--project <name>] [--target <name>]", "dotgen import <folder> [env] [--project <name>]"],
		summary: "Read existing .env files into the config, editing only the lines it needs.",
		details: ["The environment comes from the file name (.env.development) unless you give it. With a folder, each subfolder with env files becomes a target."],
		flags: ["--project <name>  the project to add to (default: from the folder name)", "--target <name>   the target (a file import only)", "--dry-run         show the plan, write nothing", "-v                show values (secrets only by length)"],
		examples: ["dotgen import apps/backend/.env.development", "dotgen import . --project myapp --dry-run"]
	},
	{
		name: "completion",
		usage: ["dotgen completion zsh|bash|fish"],
		summary: "Print a shell completion script.",
		examples: ["dotgen completion zsh > ~/.zfunc/_dotgen", "dotgen completion bash > /etc/bash_completion.d/dotgen", "dotgen completion fish > ~/.config/fish/completions/dotgen.fish"]
	}
]

const globalOptions = [
	"--help, -h     help for any command (dotgen help <command> works too)",
	"--version, -V  print the version",
	"--json         machine-readable output (check, list, get, set, vault, skill); errors become {\"error\": {\"code\", \"message\"}}",
	"--dry-run      show what would change, change nothing",
	"--force        allow overwriting files dotgen didn't generate",
	"-v, --verbose  show values (secrets only by length)",
	"",
	"Colors are off when output isn't a terminal or NO_COLOR is set."
]

export function overview(): string {
	const lines = ["Usage:"]
	for (const command of commands) {
		const [first] = command.usage
		lines.push(`  ${first!.padEnd(58)} ${command.summary.split(". ")[0]!.replace(/\.$/, "")}`)
	}
	lines.push("", "Options:", ...globalOptions.map((line) => (line ? `  ${line}` : "")), "", "Run `dotgen help <command>` for details and examples.")
	return lines.join("\n")
}

export function helpFor(name: string): string | undefined {
	const command = commands.find((item) => item.name === name || (name === "all" && item.name === "generate"))
	if (!command) return undefined
	const lines = [command.summary, "", "Usage:", ...command.usage.map((line) => `  ${line}`)]
	if (command.details) lines.push("", ...command.details)
	if (command.flags) lines.push("", "Options:", ...command.flags.map((line) => `  ${line}`))
	lines.push("", "Examples:", ...command.examples.map((line) => `  ${line}`))
	return lines.join("\n")
}

// Subcommand words for completion.
const subcommands: Record<string, string[]> = {
	vault: ["status", "migrate", "access", "log"],
	skill: ["install"],
	completion: ["zsh", "bash", "fish"]
}

const flagNames = ["--help", "--version", "--json", "--dry-run", "--force", "--verbose", "--env", "--project", "--target", "--reveal", "--secret", "--since", "--yes", "--only", "--skip", "--local", "--print", "--to"]

export function completionScript(shell: string): string | undefined {
	const names = commands.filter((item) => item.name !== "generate").map((item) => item.name)
	const words = [...names, "all", "help"]
	if (shell === "bash") {
		return `# dotgen bash completion
_dotgen() {
	local current="\${COMP_WORDS[COMP_CWORD]}" previous="\${COMP_WORDS[COMP_CWORD-1]}"
	case "$previous" in
${Object.entries(subcommands)
	.map(([name, list]) => `		${name}) COMPREPLY=($(compgen -W "${list.join(" ")}" -- "$current")); return ;;`)
	.join("\n")}
	esac
	if [[ "$current" == -* ]]; then
		COMPREPLY=($(compgen -W "${flagNames.join(" ")}" -- "$current"))
	elif [[ $COMP_CWORD -eq 1 ]]; then
		COMPREPLY=($(compgen -W "${words.join(" ")}" -- "$current"))
	fi
}
complete -F _dotgen dotgen
`
	}
	if (shell === "zsh") {
		return `#compdef dotgen
# dotgen zsh completion
_dotgen() {
	local -a commands
	commands=(
${commands
	.filter((item) => item.name !== "generate")
	.map((item) => `		'${item.name}:${item.summary.split(". ")[0]!.replace(/\.$/, "").replaceAll("'", "").replaceAll(":", " -")}'`)
	.join("\n")}
		'all:Generate an environment for every project'
		'help:Help for a command'
	)
	case "$words[2]" in
${Object.entries(subcommands)
	.map(([name, list]) => `		${name}) _values 'action' ${list.join(" ")} ;;`)
	.join("\n")}
		*)
			if [[ "$words[CURRENT]" == -* ]]; then
				_values 'option' ${flagNames.join(" ")}
			elif (( CURRENT == 2 )); then
				_describe 'command' commands
			fi
			;;
	esac
}
_dotgen "$@"
`
	}
	if (shell === "fish") {
		const lines = ["# dotgen fish completion", "complete -c dotgen -f"]
		for (const item of commands.filter((entry) => entry.name !== "generate")) {
			lines.push(`complete -c dotgen -n "__fish_use_subcommand" -a ${item.name} -d '${item.summary.split(". ")[0]!.replace(/\.$/, "").replaceAll("'", "")}'`)
		}
		lines.push(`complete -c dotgen -n "__fish_use_subcommand" -a all -d 'Generate an environment for every project'`)
		for (const [name, list] of Object.entries(subcommands)) lines.push(`complete -c dotgen -n "__fish_seen_subcommand_from ${name}" -a '${list.join(" ")}'`)
		for (const flag of flagNames) lines.push(`complete -c dotgen -l ${flag.slice(2)}`)
		return `${lines.join("\n")}\n`
	}
	return undefined
}
