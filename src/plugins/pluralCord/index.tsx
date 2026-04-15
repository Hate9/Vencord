/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Ms. Haze
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DataStore } from "@api/index";
import ErrorBoundary from "@components/ErrorBoundary";
import { Devs } from "@utils/constants";
import definePlugin from "@utils/types";
import { Channel, Message, User } from "@vencord/discord-types";
import { RestAPI } from "@webpack/common";

const endpointUrl = "https://pc.thoughtsofmine.ca";

interface UsernameProps {
    author: { nick: string; authorId: string; };
    channel: Channel;
    message: Message;
    withMentionPrefix?: boolean;
    isRepliedMessage: boolean;
    userOverride?: User;
}

interface SystemMember {
    id: number,
    name: string,
    profilePicture: string | undefined, // for now
    color: string | undefined,
    pronouns: string | undefined,
    bio: string | undefined,
    bannerImage: string | undefined, // for now
    status: string | undefined;
}

interface SystemInfo {
    name: string,
    longBio: string | undefined,
    "members": SystemMember[];
}

async function storeUserData(data: Map<string, SystemInfo | null>) {
    return await DataStore.set("PluralCordUserData", data);
}
async function retreiveUserData(): Promise<Map<string, SystemInfo | null> | undefined> {
    return await DataStore.get("PluralCordUserData");
}

var userData: Map<string, SystemInfo | null> = new Map();

async function setupUserData() {
    userData = await retreiveUserData() ?? new Map();
}

async function fetchSystemInfo(id: string): Promise<void> {
    try {
        const { body } = await RestAPI.get({
            url: endpointUrl + "/" + id + "/",
        });
        userData.set(id, body);
    }
    catch {
        userData.set(id, null);
    }
    await storeUserData(userData);
    return;
}

function getSystemInfo(id: string): SystemInfo | null | undefined {
    const mapData = userData.get(id);
    if (mapData === null) {
        fetchSystemInfo(id);
        return null;
    }
    else if (mapData === undefined) {
        fetchSystemInfo(id);
        return undefined;
    }
    else {
        return mapData;
    }
}

const charset = [String.fromCodePoint(0x200C), String.fromCodePoint(0x200D), String.fromCodePoint(0x2060), String.fromCodePoint(0x2062), String.fromCodePoint(0x2063), String.fromCodePoint(0x2064)];
const prefix = charset[2] + charset[3] + charset[0] + charset[2];

function base10ToBase6(input: number): string {
    let outstr = "";
    let negative = false;
    if (input < 0) {
        negative = true;
        input *= -1;
    }
    if (input === 0) {
        return charset[0] + charset[0];
    }
    while (input !== 0) {
        outstr = charset[input % charset.length] + outstr;
        input = Math.floor(input / charset.length);
    }
    if (negative) {
        outstr = charset[0] + charset[0] + outstr;
    }
    else {
        outstr = charset[0] + outstr;
    }
    return outstr;
}
function base6ToBase10(input: string): number {
    let mult = 1;
    let outval = 0;
    const negative = input.substring(0, 2) === charset[0] + charset[0];
    for (const char of input.split("").reverse().join("")) {
        const num = charset.indexOf(char);
        outval += num * mult;
        mult *= charset.length;
    }
    if (negative) {
        outval *= -1;
    }
    return outval;
}
function getFronterFromMessage(text: string): number | null {
    let startIndex = text.indexOf(prefix);
    if (startIndex === -1) {
        return null;
    }
    let lastIndex = -1;
    for (const char of charset) {
        const index = text.lastIndexOf(char);
        if (index > lastIndex) {
            lastIndex = index;
        }
    }
    if (lastIndex === -1) {
        return null;
    }
    startIndex += prefix.length + 1;

    const substr = text.substring(startIndex, lastIndex + 1);

    return base6ToBase10(substr);
}

export default definePlugin({
    name: "PluralCord",
    description: "PluralKit-style proxying, without any bots!",
    authors: [Devs.msHaze],

    start() {
        setupUserData();
    },
    stop() { },
    patches: [
        // Patch 1: Username display
        {
            find: '="SYSTEM_TAG"',
            replacement: {
                match: /(?<=onContextMenu:\i,children:)\i\?(?=.{0,100}?user[Nn]ame:)/,
                replace: "$self.renderUsername(arguments[0]),_oldChildren:$&"
            }
        },
        // Patch 2: Avatar display — intercept avatarSrc in the message header avatar component.
        // The inner avatar function destructures {props:<var>,...} from its argument.
        // We add a local alias for props, then use props.message at the avatarSrc call sites.
        {
            find: "showCommunicationDisabledStyles",
            replacement: [
                {
                    // After the destructure, insert a local alias: let _pc_props = <propsVar>;
                    match: /let\{props:(\i),[^}]+showCommunicationDisabledStyles[^}]+\}=\i,/,
                    replace: "$&_pc_props=$1,"
                },
                {
                    // Both z() call sites spread eventHandlers then pass avatarSrc
                    match: /\.\.\.(\i),avatarSrc:(\i),avatarDecorationSrc/g,
                    replace: "...$1,avatarSrc:$self.getAvatarUrl($2,_pc_props.message),avatarDecorationSrc"
                },
            ]
        },
        // Patch 3: Message grouping — break groups when fronter changes
        {
            find: ".isCommandType())||",
            replacement: {
                match: /(\i)\.author\.id!==(\i)\.author\.id/,
                replace: "$&||$self.shouldBreakGroup($1,$2)"
            }
        },
    ],
    renderUsername: ErrorBoundary.wrap(({ author, message, userOverride }: UsernameProps) => {
        try {
            const user = userOverride ?? message.author;

            const fronter = getFronterFromMessage(message.content);

            if (fronter !== null) {
                const systemInfo = getSystemInfo(user.id);
                if (systemInfo !== null && systemInfo !== undefined) {
                    const fronterInfo = systemInfo.members.filter(member => member.id === fronter).at(0);
                    if (fronterInfo !== undefined) {
                        return <>{fronterInfo.name}</>;
                    }
                }
            }

            return <>{author?.nick}</>;
        } catch {
            return <>{author?.nick}</>;
        }
    }, { noop: true }),
    getAvatarUrl(avatarSrc: string, message: Message): string {
        const fronter = getFronterFromMessage(message.content);
        if (fronter !== null) {
            const systemInfo = getSystemInfo(message.author.id);
            if (systemInfo !== null && systemInfo !== undefined) {
                const fronterInfo = systemInfo.members.filter(member => member.id === fronter).at(0);
                if (fronterInfo !== undefined && fronterInfo.profilePicture !== undefined) {
                    return endpointUrl + "/" + message.author.id + "/" + fronterInfo.profilePicture;
                }
            }
        }
        else {
            return avatarSrc;
        }
    },
    shouldBreakGroup(prevMessage: Message, message: Message): boolean {
        const prevFronter = getFronterFromMessage(prevMessage.content);
        const currentFronter = getFronterFromMessage(message.content);
        console.log("breaking?", prevMessage.content, prevFronter, message.content, currentFronter, prevFronter !== currentFronter);
        if (prevFronter !== null || currentFronter !== null) {
            return prevFronter !== currentFronter;
        }
        return false;
    },
});
