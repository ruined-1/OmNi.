import { ApplicationCommandOptionType, type APIApplicationCommandOption } from 'discord.js';
import type { SlashCommand } from '../types.ts';

export interface CommandUsage {
  usage: string;
  description: string;
  textUsage?: string;
}

function formatArgument(option: APIApplicationCommandOption): string {
  const choices = 'choices' in option && option.choices?.length
    ? `: ${option.choices.map(choice => choice.name).join('|')}`
    : '';
  const label = `${option.name}${choices}`;
  return option.required ? `<${label}>` : `[${label}]`;
}

export function commandUsages({ data, textCommand }: Pick<SlashCommand, 'data' | 'textCommand'>): CommandUsage[] {
  const collect = (path: string, description: string, options: APIApplicationCommandOption[] = []): CommandUsage[] => {
    const nested = options.flatMap(option =>
      option.type === ApplicationCommandOptionType.Subcommand || option.type === ApplicationCommandOptionType.SubcommandGroup
        ? collect(`${path} ${option.name}`, option.description, option.options)
        : []);
    if (nested.length) return nested;

    const args = options.map(formatArgument);
    return [{
      usage: [path, ...args].join(' '),
      description,
      textUsage: textCommand && [textCommand, ...args].join(' '),
    }];
  };

  const { name, description, options } = data.toJSON();
  return collect(`/${name}`, description, options);
}
