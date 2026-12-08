"""从对应 domain_chatbot.py 原样摘出的状态表及转移函数。"""

states = {               # 它定义了一个有限状态机，也就是 Finite State Machine，简称 FSM。每个状态都有三个字段：
    'Greeting': {
        'next': 'CollectAge',
        'description': "Greet the user and introduce the chatbot's purpose.",
        'collectedDataName': None  # No data collected in this state
    },
    'CollectAge': {
        'next': 'CollectGender',
        'description': "Ask the user for their age.",
        'collectedDataName': 'age'  # Collecting age
    },
    'CollectGender': {
        'next': 'CollectCurrentWeight',
        'description': "Ask the user for their gender.",
        'collectedDataName': 'gender'  # Collecting gender
    },
    'CollectCurrentWeight': {
        'next': 'CollectHeight',
        'description': "Ask the user for their current weight.",
        'collectedDataName': 'currentWeight'  # Collecting current weight
    },
    'CollectHeight': {
        'next': 'CollectActivityLevel',
        'description': "Ask the user for their height.",
        'collectedDataName': 'height'  # Collecting height
    },
    'CollectActivityLevel': {
        'next': 'CollectGoalWeight',
        'description': "Ask the user about their activity level.",
        'collectedDataName': 'activityLevel'  # Collecting activity level
    },
    'CollectGoalWeight': {
        'next': 'ProvideAdvice',
        'description': "Ask the user for their weight loss goal.",
        'collectedDataName': 'goalWeight'  # Collecting goal weight
    },
    'ProvideAdvice': {
        'next': 'FollowUp',
        'description': "Provide a detailed, personalized weight loss plan based on the collected data, following the ADVICE GUIDELINES. "
                       "The goal of this state is satisfied once the user has received the plan and replies with anything.",
        'collectedDataName': None  # No data collected in this state
    },
    'FollowUp': {
        'next': None,
        'description': "Answer the user's follow-up questions in detail, always using their collected data "
                       "(e.g. more meal ideas, a workout schedule, app recommendations, how to break a plateau). "
                       "If the user asks for 'more details', expand the plan section by section instead of asking what they mean. "
                       "If the input is unrelated to weight loss or health, briefly guide the user back.",
        'collectedDataName': None
    }
}


def next_state(current_state):
    """
    Determines the next state based on the current state.

    Parameters:
    - current_state: The current state of the conversation.

    Returns:
    - The name of the next state.
    """
    # Get the next state from the current state's information
    next_state = states[current_state]['next']

    # If there's no next state defined, it means we're at the end of the flow or in an unhandled situation
    if not next_state:
        return None

    return next_state
