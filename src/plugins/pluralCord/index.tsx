/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Ms. Haze
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChatBarButton, ChatBarButtonFactory } from "@api/ChatButtons";
import { DataStore } from "@api/index";
import { addMessagePreSendListener, MessageSendListener, removeMessagePreSendListener } from "@api/MessageEvents";
import ErrorBoundary from "@components/ErrorBoundary";
import { Devs } from "@utils/constants";
import definePlugin, { IconComponent } from "@utils/types";
import { Channel, Message, User } from "@vencord/discord-types";
import { Menu, Popout, RestAPI, useRef, UserStore, useState } from "@webpack/common";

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
var currentUserData: SystemInfo | null | undefined = null;
var currentUserFronter: number | null = null;

async function setupUserData() {
    userData = await retreiveUserData() ?? new Map();
    const currentUserId = UserStore.getCurrentUser().id;
    await fetchSystemInfo(currentUserId);
    currentUserData = userData.get(currentUserId);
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

const PluralCordIcon: IconComponent = ({ height = 20, width = 20, className }) => {
    // TODO: replace with a real icon
    return (
        <svg width={width} height={height} viewBox="0 0 24 24" className={className}>
            <path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z" />
        </svg>
    );
};

function getMemberAvatarUrl(member: SystemMember): string | undefined {
    if (!member.profilePicture) return undefined;
    return endpointUrl + "/" + UserStore.getCurrentUser().id + "/" + member.profilePicture;
}

function MemberSelector({ onClose, onSelect }: { onClose: () => void; onSelect: (id: number | null) => void; }) {
    if (!currentUserData) return null;

    return (
        <Menu.Menu navId="vc-pluralcord-members" onClose={onClose}>
            <Menu.MenuItem
                id="pluralcord-member-none"
                label={
                    <span style={{ fontWeight: currentUserFronter === null ? 700 : 400 }}>
                        None
                    </span>
                }
                action={() => {
                    currentUserFronter = null;
                    onSelect(null);
                }}
            />
            <Menu.MenuSeparator />
            {currentUserData.members.map(member => {
                const isSelected = member.id === currentUserFronter;
                const avatarUrl = getMemberAvatarUrl(member);

                return (
                    <Menu.MenuItem
                        id={`pluralcord-member-${member.id}`}
                        key={member.id}
                        label={
                            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                {avatarUrl
                                    ? <img src={avatarUrl} width={20} height={20} style={{ borderRadius: "50%", flexShrink: 0 }} />
                                    : <div style={{ width: 20, height: 20, borderRadius: "50%", backgroundColor: "var(--background-tertiary)", flexShrink: 0 }} />
                                }
                                <span style={{
                                    color: member.color ?? undefined,
                                    fontWeight: isSelected ? 700 : 400,
                                }}>
                                    {member.name}
                                </span>
                            </div>
                        }
                        action={() => {
                            currentUserFronter = member.id;
                            onSelect(member.id);
                        }}
                    />
                );
            })}
        </Menu.Menu>
    );
}

const PluralCordButton: ChatBarButtonFactory = ({ isMainChat }) => {
    if (!isMainChat) return null;
    if (!currentUserData) return null;

    const [show, setShow] = useState(false);
    const [selectedId, setSelectedId] = useState<number | null>(currentUserFronter);
    const buttonRef = useRef<HTMLDivElement>(null);

    const member = selectedId != null ? currentUserData.members.find(m => m.id === selectedId) : null;
    const avatarUrl = member ? getMemberAvatarUrl(member) : undefined;

    return (
        <div ref={buttonRef}>
            <Popout
                position="top"
                align="center"
                animation={Popout.Animation.NONE}
                shouldShow={show}
                onRequestClose={() => setShow(false)}
                targetElementRef={buttonRef}
                renderPopout={() => (
                    <MemberSelector
                        onClose={() => setShow(false)}
                        onSelect={id => {
                            setSelectedId(id);
                            setShow(false);
                        }}
                    />
                )}
            >
                {(_, { isShown }) => (
                    <ChatBarButton
                        tooltip={isShown ? null as any : `PluralCord${member ? ` — ${member.name}` : ""}`}
                        onClick={() => setShow(v => !v)}
                    >
                        {avatarUrl
                            ? <img src={avatarUrl} width={20} height={20} style={{ borderRadius: "50%" }} />
                            : <PluralCordIcon />}
                    </ChatBarButton>
                )}
            </Popout>
        </div>
    );
};

const preSendListener: MessageSendListener = (channelId, messageObj, options) => {
    if (currentUserFronter !== null) {
        messageObj.content = messageObj.content + prefix + base10ToBase6(currentUserFronter);
    }
};

export default definePlugin({
    name: "PluralCord",
    description: "PluralKit-style proxying, without any bots!",
    authors: [Devs.msHaze],
    dependencies: ["MessageEventsAPI"],

    chatBarButton: {
        icon: PluralCordIcon,
        render: PluralCordButton
    },

    start() {
        setupUserData();
        addMessagePreSendListener(preSendListener);
    },
    stop() {
        removeMessagePreSendListener(preSendListener);
    },
    patches: [
        // Usernames in messages
        {
            find: '="SYSTEM_TAG"',
            replacement: {
                match: /(?<=onContextMenu:\i,children:)\i\?(?=.{0,100}?user[Nn]ame:)/,
                replace: "$self.renderUsername(arguments[0]),_oldChildren:$&"
            }
        },
        // Avatars in messages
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
        // Message grouping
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

        return avatarSrc;
    },
    shouldBreakGroup(prevMessage: Message, message: Message): boolean {
        const prevFronter = getFronterFromMessage(prevMessage.content);
        const currentFronter = getFronterFromMessage(message.content);
        if (prevFronter !== null || currentFronter !== null) {
            return prevFronter !== currentFronter;
        }
        return false;
    },
});
